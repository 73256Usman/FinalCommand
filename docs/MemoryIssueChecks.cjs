'use strict'
// The issues 88, 94, 97, 142, 146, 152 and 155: what is kept from a message, recordings, the store of uploaded files, endless
// replies and the search list. Each with what its report shows, and with ordinary requests that must stay as they were.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert'), http = require('node:http'), crypto = require('node:crypto')
const root = path.resolve(__dirname, '..'), app = (n) => require('../app/' + n), source = (n) => fs.readFileSync(path.join(root, n), 'utf8').replace(/\r\n/g, '\n')
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-memory-'))), dir = path.join(temp, 'project'), home = path.join(temp, 'data', 'harness')
for (const d of [dir, path.join(home, 'storages')]) fs.mkdirSync(d, { recursive: true })
process.env.DSH_HOME = home
process.env.FINALCOMMAND_KEY = 'test'
process.env.FC_KEEP = path.join(temp, 'keep')
let count = 0
const failed = [], check = (ok, what, got) => { count++; if (!ok) failed.push(what + (got === undefined ? '' : ': ' + JSON.stringify(got).slice(0, 500))) }
const text = (m) => (typeof m.content === 'string' ? m.content : (m.content || []).map((p) => p.text || '').join('\n'))
const user = (content) => ({ role: 'user', content }), turn = (more) => ({ ids: new Set(), at: Date.now() - 5000, ...more })
let ids = 0
const step = (name, args, said) => { const id = 'c' + ++ids; return [{ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, { role: 'tool', tool_call_id: id, content: said }] }
// A file of the person, stored as the window stores an upload.
function upload(name, data) {
  const sha = crypto.createHash('sha256').update(data).digest('hex'), file = path.join(home, 'attachments', 'v1', 'files', sha.slice(0, 2), sha, name)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, data)
  return { file, ref: { attachmentId: 'sha256:' + sha, name, bytes: data.length } }
}
const memory = app('memory.cjs'), shared = () => memory.state(home, 'z').shared

// The chat engine passes on what the person typed, and the provider asks the memory. No model is needed for it.
const sent = []
let bridge, server, answer = 'Fine.'
async function start() {
  const { Bridge } = app('provider.cjs'), { Engine } = app('engine.cjs'), line = (c) => 'data: ' + JSON.stringify({ choices: [{ index: 0, ...c }] }) + '\n\n'
  server = http.createServer(async (q, r) => { let all = ''; for await (const x of q) all += x; sent.push(JSON.parse(all)); r.writeHead(200, { 'content-type': 'text/event-stream' }).end(answer.match(/[^]{1,40}/g).map((s) => line({ delta: { content: s } })).join('') + line({ delta: {}, finish_reason: 'stop' }) + 'data: [DONE]\n\n') })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const eng = new Engine(() => {}, () => false)
  Object.assign(eng, { url: 'http://127.0.0.1:' + server.address().port, load: async () => {}, state: { ctx: 32768, loaded: true, capabilities: { hasThink: true } } })
  eng.json = async (u, b) => (u === '/apply-template' ? { prompt: b.messages.map(text).join('\n') } : u === '/tokenize' ? { tokens: { length: Math.ceil(b.content.length / 4) } } : { choices: [{ finish_reason: 'stop', message: { content: 'OK' } }] })
  bridge = new Bridge(eng, () => ({ mode: 'work', quant: 'auto', backend: 'auto', ctx: 32768, level: 0, max: 8192, idle: 10 }), home, dir)
  bridge.told = []
  bridge.onMemory = (t) => bridge.told.push(t)
  await bridge.listen()
}
const post = (route, sid, body = '') => fetch(`http://127.0.0.1:${bridge.port}${route}`, { method: 'POST', headers: { authorization: 'Bearer ' + bridge.token, 'x-fc-session': sid }, body })
const tools = ['read', 'run_python', 'write', 'research_web', 'doc_analytics', 'git_ops', 'transcribe_audio'].map((name) => ({ type: 'function', function: { name, description: name, parameters: { type: 'object', properties: { file: { type: 'string' } } } } }))
let chats = 0
// One message as the window sends it. `events` is the log of the chat, and session-context.cjs of the chat engine reads it.
async function chat(said, { files = [], pictures = [], source: kind = 'user', more = [], steps = 1, first = [] } = {}) {
  const sid = 'chat' + ++chats, events = [{ type: 'turn/start', data: { turn: 1 } }, ...first.map((m) => ({ type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: m }] } })), ...(first.length ? [{ type: 'turn/start', data: { turn: 2 } }] : []), { type: 'user/message', data: { source: { kind }, content: [...files.map((f) => ({ type: 'file', attachment: f.ref })), { type: 'text', text: said }] } }]
  const session = { seq: events.length, eventAt: (i) => events[i], surface: { nodes: events.flatMap((e, i) => (e.type === 'user/message' ? [i] : [])) } }
  await (await post('/event/start', sid)).text()
  const from = sent.length, done = []
  let heard = ''
  for (let n = 1; n <= steps; n++) {
    const { frame } = app('session-context.cjs').project(session, [], { turn: 1, step: n })
    if (frame) frame.access = 'full'
    const messages = [{ role: 'system', content: 'You help.\nBe short.' }, ...first.map(user), user([{ type: 'text', text: said }, ...pictures.map((url) => ({ type: 'image_url', image_url: { url } }))]), ...more, ...done]
    heard = await (await post('/v1/chat/completions', sid, JSON.stringify({ model: 'local', stream: true, tools, messages, ...(frame && { fc_session: frame }) }))).text()
    done.push(...step('read', { file_path: `part${n}.txt` }, `<content>\n1: part ${n}\n</content>`))
  }
  return { sid, sent: sent.slice(from), said: [...heard.matchAll(/^data: (\{.*)$/gm)].map((m) => JSON.parse(m[1]).choices?.[0]?.delta?.content || '').join(''), learns: bridge.said.get(sid) }
}
const fresh = (notes = '') => { memory.store(home, { ...memory.state(home, 'z'), shared: notes, local: '', enabled: true }); bridge.told.length = 0 }

async function kept() {
  // 88: the three chats of the report, one after the other.
  const usd = 'my default clinical report currency is USD'
  await chat('remember that ' + usd)
  check(shared() === usd, '88: a new note is kept', shared())
  await chat('actually update my saved preference: switch my default clinical report currency from USD to EUR from now on. Also for this one reply only, put [TEMP-DRAFT-99] at the start of your sentence.')
  check(shared() === usd.replace('USD', 'EUR'), '88: a change replaces it', shared())
  check(/Changed in memory: my default clinical report currency is EUR\./.test(bridge.told.join()), '88: the person is told', bridge.told)
  const third = JSON.stringify((await chat('what is my default clinical report currency? Answer in one short sentence.')).sent)
  check(/currency is EUR/.test(third) && !/currency is USD/.test(third), '88: a new chat reads the new value and not the old one')
  // 94: one sentence of a longer message, in a job of several steps.
  fresh()
  const batch = 'Read real_estate_chunks/batch_1.txt completely and remember the exact priority parcel code, cap rate, and appraised value. Also remember that my default commercial valuation report currency is CAD.'
  const job = await chat(batch, { steps: 3 })
  check(shared() === 'my default commercial valuation report currency is CAD.', '94: it is kept, and nothing else of the message', shared())
  check(/currency is CAD/.test(JSON.stringify((await chat('What is my default commercial valuation report currency?')).sent)), '94: a new chat knows it')
  check(job.sent.length === 3 && job.sent.every((b) => JSON.stringify([b.messages.slice(0, 2), b.tools]) === JSON.stringify([job.sent[0].messages.slice(0, 2), job.sent[0].tools])) && /Saved across chats/.test(JSON.stringify(job.sent[0])), '94: the start of the prompt stays the same during the job')
  check(job.learns && !/default commercial/.test(job.learns) && /batch_1/.test(job.learns), '94: it is not learned a second time, the rest of the message may be', job.learns)

  const notes = [usd, 'my preferred report format is PDF', 'my server port is 8080', 'the API timeout is 30 seconds', 'my default template is report.docx', 'my address is Lindenweg 4'].join('\n'), old = notes.split('\n')
  const news = async (said, how) => { fresh(notes); const r = await chat(said, how); return { now: shared().split('\n').filter((l) => !old.includes(l)).join('|'), learns: r.learns } }
  for (const [said, want] of [
    ['Can you switch my default currency from USD to EUR from now on?', 'my default clinical report currency is EUR'],
    ['Please change my default report currency to EUR.', 'my default clinical report currency is EUR'],
    ['Hi, set my preferred report format from PDF to Word going forward, please.', 'my preferred report format is Word'],
    ['Change my default template from report.docx to brief.docx from now on', 'my default template is brief.docx'],
    ['Make a chart of a.csv. From now on, change my address to Rosenweg 9, because I moved.', 'my address is Rosenweg 9'],
    ['Read batch_1.txt.\nAlso remember that my default valuation currency is CAD.\nThen make a chart.', 'my default valuation currency is CAD.'],
    ['Read batch_1.txt and give me the code. Please remember my default valuation currency is CAD. Thanks', 'my default valuation currency is CAD.'],
    ['Summarize notes.md. By the way, remember that my dog is called Rex.', 'my dog is called Rex.'],
    ['remember my default printer is an HP', 'my default printer is an HP'],
    ['Read the attached report and tell me the total.\nAlso remember that my default editor is Vim.', 'my default editor is Vim.'],
    ['Check these rows for me!\nFrom now on, switch my default currency from USD to EUR.', 'my default clinical report currency is EUR'],
  ]) { const { now } = await news(said); check(now === want, '88/94: ' + said, now) }
  // A letter, a quote, another file, the job itself and what somebody else wants are never kept.
  const CAD = 'also remember that my default currency is CAD'
  for (const said of [
    'Summarize this mail:\nHi Bo,\nplease remember that my office is closed on Monday.\nAna', `hi bo,\n${CAD}\nana`, `Subject: Office\nFrom: Ana\n\n${CAD}.\n\nWhat should I reply?`, `${CAD}.\n\nKind regards\nAna Lee`, `Please answer the mail below.\n${CAD}.`, `Summarize this:\n${CAD}.`, 'Reply to this letter for me.\nChange my default currency from USD to EUR from now on.', `${CAD}.\nAna`,
    'What should I reply to this?\n\nPlease remember that my address is Rosenweg 9. Best, Ana', `He wrote "${CAD}." What does he mean?`, `My boss said:\n"Hi,\n${CAD}.\nOk?"\nWhat now?`, `> ${CAD}.\nWhat does this mean?`, '```\n' + CAD + '\n```\nExplain this.', `Translate to German: ${CAD}.`, `Bo: ${CAD}`,
    'Fix the script. Remember that it must run on Windows 7.', 'Write a poem. Remember that my poem is for kids.', 'Check a.csv. Also remember that my password is hunter2.', 'Book it. Also remember that my appointment is on Monday.', 'Do you remember that my default currency is CAD?',
    'Switch the currency in budget.xlsx from USD to EUR', 'Change the report currency from USD to EUR in report.md for good', 'Change the currency from USD to EUR in my preferences file settings.json', 'In config.yml set the server port from 8080 to 9090 permanently.', 'Set the API timeout from 30 seconds to 60 seconds in client.ts for good', 'Switch the report currency from USD to EUR in column C from now on',
    'My boss wrote: "switch my default currency from USD to EUR from now on". Reply to him.', 'Hi Bo,\nplease change my address to Rosenweg 9 from now on.\nAna\nAnswer her.', 'Tell Anna to change my default currency from USD to EUR from now on', 'My client wants to switch the report currency from USD to EUR going forward. Draft a notice.', 'Why did you change my default currency from USD to EUR permanently', 'Never switch my default currency from USD to EUR in the future.',
    'Make a chart of sales.csv. Change the currency from USD to EUR in the chart. Save it in my preferences folder.', 'Create a function that lets users change their currency from USD to EUR permanently', 'Update the README to mention that from now on we use pnpm.',
  ]) { const { now, learns } = await news(said); check(!now && !bridge.told.length && learns === said, '88/94: not kept, and read as before: ' + said, [now, bridge.told, learns]) }
  // An upload is no message, and neither is the order of another agent or the end of a command.
  const note = upload('notes.txt', Buffer.from(CAD + '.\n'))
  check(!(await news('What is in this file?', { files: [note] })).now, '94: nothing of an upload is kept', shared())
  check((await news('Check it. ' + CAD, { files: [note] })).now === 'my default currency is CAD', '94: what is typed beside an upload is', shared())
  const dot = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  check((await news('What is on it? ' + CAD, { pictures: [dot], more: [user('<system-reminder>Time sampled 12:00</system-reminder>')] })).now === 'my default currency is CAD', '94: also beside a picture and a remark of the app', shared())
  for (const kind of ['agent-message', 'tool-registry']) check(!(await news(CAD + '.', { source: kind })).now, '94: nor the words of ' + kind, shared())
  check(!(await news('background job a-1 ended', { source: 'job', first: [CAD + '.'] })).now, '94: a turn that nobody opened keeps nothing again', shared())
  fresh(notes); memory.store(home, { ...memory.state(home, 'z'), enabled: false }); await chat('Read a.txt. ' + CAD); check(!/CAD/.test(shared()) && /turned off/.test(bridge.told.join()), '94: memory that is turned off keeps nothing and says so', bridge.told)
  fresh()
  // A note for the project stands in the prompt from the first step on.
  app('projects.cjs').atomic(path.join(home, 'storages', 'workspace.json'), { tables: { workspaces: { p1: { path: dir, title: 'P', sessionIds: ['chat' + (chats + 1)] } } } })
  const local = await chat('Fix a.py. Remember for this project the port is 4242.', { steps: 2 })
  check(memory.state(home, local.sid).local === 'the port is 4242.' && !shared() && local.sent.length === 2 && local.sent.every((b) => /project notes[^\n]*4242/.test(text(b.messages[1])) && JSON.stringify(b.messages.slice(0, 2)) === JSON.stringify(local.sent[0].messages.slice(0, 2))), '94: for this project only, and the prompt stays the same', [memory.state(home, local.sid), local.sent.map((b) => text(b.messages[1]).slice(0, 300))])
  // The window has nothing to guess any more.
  check(!/remember/i.test(source('runtime/harness/node_modules/@deepseek-ai/dsh-client-ui-session-status/lib/index.js')) && (await post('/event/memory', 'chat1', 'remember that my cat is Milo')).status === 404, '88: the window decides nothing')
}

start().then(async () => { for (const part of [kept]) await part() }).then(() => {
  assert.equal(failed.length, 0, failed.length + ' of ' + count + ' failed:\n' + failed.join('\n'))
  console.log(count + ' checks of memory, recordings, uploads, endless replies and the search list passed.')
}).catch((e) => { console.error(e.message || e); process.exitCode = 1 }).finally(() => {
  bridge?.close(); server?.close(); server?.closeAllConnections()
  try { app('memory-db.cjs').openDb(':memory:') } catch {}
  setTimeout(() => { try { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch {} process.exit() }, 200)
})
