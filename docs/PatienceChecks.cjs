'use strict'
// A slow PC reads a long chat for minutes before the first word. Nothing may give up meanwhile. The times are shortened.
const assert = require('node:assert/strict'), http = require('node:http'), path = require('node:path')
const { alive, unlimited } = require('../app/patience.cjs')
const OpenAI = require(path.join(__dirname, '../runtime/harness/node_modules/openai')).OpenAI
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), pass = (s) => console.log('PASS ' + s)
const piece = (text, end) => 'data: ' + JSON.stringify({ id: '1', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: text }, finish_reason: end || null }] }) + '\n\n'
const ways = {
  slow: async (res) => { await wait(500); res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(piece('Hello ')); await wait(400); res.write(piece('there', 'stop')); res.end('data: [DONE]\n\n') },
  quick: async (res) => { res.writeHead(200, { 'content-type': 'text/event-stream', 'x-own': 'yes' }); res.end(piece('Hi', 'stop') + 'data: [DONE]\n\n') },
  halves: async (res) => { const p = piece('One piece', 'stop'); res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(p.slice(0, 40)); await wait(400); res.write(p.slice(40)); res.end('data: [DONE]\n\n') },
  late: async (res) => { await wait(400); if (!res.failLate({ message: 'Context length exceeded: 9 of 8' })) throw Error('no late error') },
  soon: async (res) => { assert.equal(res.failLate({ message: 'x' }), false); res.writeHead(409, { 'content-type': 'application/json' }); res.end('{"error":{"message":"Choose a model first."}}') },
}
const seen = {}
const server = http.createServer((q, res) => { const way = q.url.split('/')[1]; q.resume(); alive(res, { first: 100, every: 60 }); ways[way](res).catch((e) => { seen[way] = e; res.destroy() }) })
async function main() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const url = 'http://127.0.0.1:' + server.address().port + '/'
  const ask = async (way) => {
    const client = new OpenAI({ apiKey: 'x', baseURL: url + way, maxRetries: 0 })
    let said = ''
    for await (const c of await client.chat.completions.create({ model: 'm', stream: true, messages: [{ role: 'user', content: 'x' }] })) said += c.choices[0].delta.content || ''
    return said
  }
  assert.equal(await ask('slow'), 'Hello there')
  const raw = await (await fetch(url + 'slow')).text()
  assert.ok((raw.match(/^: still working$/gm) || []).length >= 4, raw)
  pass('a chat that waits long gets a sign of life and then the whole answer')
  assert.equal(await ask('quick'), 'Hi')
  assert.equal((await fetch(url + 'quick')).headers.get('x-own'), 'yes')
  assert.equal(await ask('halves'), 'One piece')
  pass('a quick answer is left alone and nothing is put into the middle of a piece')
  await assert.rejects(ask('late'), /Context length exceeded: 9 of 8/)
  await assert.rejects(ask('soon'), (e) => e.status === 409 && /Choose a model first/.test(e.message))
  assert.deepEqual(seen, {})
  pass('an error arrives with its words, soon or late')
  assert.equal(unlimited().dispatcher?.constructor?.name, 'Agent')
  assert.equal(await (await fetch(url + 'quick', unlimited())).text(), await (await fetch(url + 'quick')).text())
  pass('the app waits for its engine without a time limit')
}
main().catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => { server.closeAllConnections(); server.close() })
