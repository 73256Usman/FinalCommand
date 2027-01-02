'use strict'
// The chat engine gives a chat the notes of its project (AGENTS.md, CLAUDE.md) and looks for them up to the folder with .git. The folder of the
// person's projects lies inside the app, so where the app was installed with git, every chat got the app's own notes for developers.
// The real chat engine runs here, and a small server takes the place of the model.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict')
const { Bridge } = require('../app/provider.cjs'), { Engine } = require('../app/engine.cjs')
const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-notes-'))), sent = []
const put = (file, text) => { file = path.join(top, file); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text) }
const text = (m) => (typeof m.content === 'string' ? m.content : (m.content || []).map((p) => p.text || '').join('\n'))
const line = (c) => 'data: ' + JSON.stringify({ choices: [{ index: 0, ...c }] }) + '\n\n'
const server = http.createServer(async (q, r) => { let all = ''; for await (const x of q) all += x; sent.push(JSON.parse(all)); r.writeHead(200, { 'content-type': 'text/event-stream' }).end(line({ delta: { content: 'Fine.' } }) + line({ delta: {}, finish_reason: 'stop' }) + 'data: [DONE]\n\n') })
const engine = new Engine(() => {}, () => false)
engine.json = async (u, b) => (u === '/apply-template' ? { prompt: b.messages.map(text).join('\n') } : u === '/tokenize' ? { tokens: { length: Math.ceil(b.content.length / 4) } } : { choices: [{ finish_reason: 'stop', message: { content: 'OK' } }] })

// Sends a message in a new chat of this folder and returns what the model was sent.
let chats = 0
async function notes(folder, env = {}) {
  Object.assign(engine, { url: 'http://127.0.0.1:' + server.address().port, load: async () => {}, state: { ctx: 32768, loaded: true, capabilities: { hasThink: true } } })
  const home = path.join(top, 'home', String(++chats)), bridge = new Bridge(engine, () => ({ mode: 'work', quant: 'auto', backend: 'auto', ctx: 32768, level: 0, max: 8192, idle: 10 }), home, path.join(top, folder))
  await bridge.listen()
  try {
    Object.assign(bridge.env, env)
    const from = sent.length, child = bridge.spawn('headless', ['--json', '-'], 'pipe')
    let out = ''
    for (const o of [child.stdout, child.stderr]) o.on('data', (d) => (out += d))
    child.stdin.end('hello there')
    const late = setTimeout(() => child.kill(), 60000)
    await new Promise((r) => child.on('close', r)); clearTimeout(late)
    assert.equal(sent.length, from + 1, 'The chat engine asks the model once: ' + out.slice(-600))
    return sent.at(-1).messages.map(text).join('\n')
  } finally { bridge.close() }
}
const named = (s) => [...new Set(s.match(/\b(?:APP|SHELF|OWN|CLONED|AWAY) NOTES\b/g) || [])].map((x) => x.split(' ')[0]).join()

;(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  put('app/.git/HEAD', 'ref: refs/heads/release\n'); put('app/CLAUDE.md', 'APP NOTES for developers')
  put('app/workspace/Projects/General/a.txt', 'a'); put('app/workspace/Projects/Own/AGENTS.md', 'OWN NOTES')
  put('app/workspace/Projects/Cloned/.git/HEAD', 'ref: refs/heads/x\n'); put('app/workspace/Projects/Cloned/CLAUDE.md', 'CLONED NOTES'); put('app/workspace/Projects/Cloned/src/a.js', '1')
  put('away/.git/HEAD', 'ref: refs/heads/x\n'); put('away/CLAUDE.md', 'AWAY NOTES'); put('away/src/a.js', '1')
  // Without the folder of the projects it is as it was before. This shows that the check would notice the fault.
  const [before, after] = [await notes('app/workspace/Projects/General', { FINALCOMMAND_ROOTS: '[]' }), await notes('app/workspace/Projects/General')].map(named)
  assert.equal(before, 'APP', 'Without the end of the walk the notes of the app are found')
  assert.equal(after, '', 'A chat without a project folder gets no notes of the app')
  assert.equal(named(await notes('app/workspace/Projects/Own')), 'OWN', 'A project in the workspace gets its own notes, and not those of the app')
  assert.equal(named(await notes('app/workspace/Projects/Cloned/src')), 'CLONED', 'A repository in the workspace gets the notes from its top')
  assert.equal(named(await notes('away/src')), 'AWAY', 'So does a repository somewhere else')
  put('app/workspace/AGENTS.md', 'SHELF NOTES')
  assert.equal(named(await notes('app/workspace/Projects/Own')), 'SHELF,OWN', 'Notes for all projects count as well')
  console.log('PASS  The notes of the app stay out of the chats, and those of a project are read')
})().catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => { server.close(); fs.rmSync(top, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); process.exit() })
