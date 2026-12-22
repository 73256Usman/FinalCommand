'use strict'
// What can be set up by asking: which requests count, who may start it, and that nothing is called connected untested.
const test = require('node:test')
const assert = require('node:assert/strict')
const setup = require('../app/setup.cjs')
test('Requests to set something up are told apart from ordinary work', () => {
  const yes = {
    'connect my notion': 'connect notion', 'hey can you link my jira pls': 'connect atlassian', 'sign me in to gmail': 'connect gmail', 'log into my outlook account': 'connect outlook',
    'add the mcp server https://tools.example.org/mcp': 'connect tools_example', 'add this mcp server: npx -y @modelcontextprotocol/server-memory': 'connect memory',
    'remove the linear connector': 'disconnect linear', 'is sentry connected?': 'status sentry', 'connect my github account here is my username kilo': 'connect github', 'set up my stripe account': 'connect stripe',
    'turn on project search': 'connect project_search',
  }
  for (const [said, want] of Object.entries(yes)) { const w = setup.wants(said); assert.equal(w && w.op + ' ' + w.id, want, said) }
  for (const said of ['what is connected right now?', 'which connectors do i have', 'is anything connected', 'list my mcp connectors']) assert.equal(setup.wants(said)?.op, 'list', said)
  for (const said of ['when is high tide in Bergen today? use the connector', 'what are my open tasks in the linear connector', 'which issues are open? check with the sentry connector']) assert.equal(setup.wants(said), null, said)
  for (const said of ['remove the stripe column from data.csv', 'start with the backup plan document', 'add the numbers from my notion export to a table', 'write a script that connects to slack', 'how do i connect notion', 'summarize the linear regression in notes.md', 'connect the dots between these two reports', 'set up a meeting with the teams', 'install the slack app', 'list all accounts in customers.csv', 'add a trello link to the page', 'what is a deep wiki'])
    assert.equal(setup.wants(said), null, said)
})
const services = (extra) => ({ account: async () => ({ state: 'out' }), links: () => [{ label: 'Linear', status: 'connected', count: 21 }], ready: { pictures: () => true, recordings: () => false }, ...extra })
const go = (text, args, o = {}) => {
  const asked = []
  return setup.desktop(args, { i: { text, fileAccess: o.full ? 'full' : 'ask' }, services: services(o.services), ask: async (...x) => { asked.push(x); if (o.no) throw Error('Cancelled.') }, github: async (op) => 'github ' + op }).then((r) => ({ ...r, asked }))
}
test('Only what the person named is set up', async () => {
  assert.equal((await go('connect my linear', { action: 'connect', service: 'linear' })).connector.url, 'https://mcp.linear.app/mcp')
  await assert.rejects(go('connect my linear', { action: 'connect', service: 'notion' }), /request is about Linear/)
  await assert.rejects(go('summarize this page', { action: 'connect', address: 'https://bad.example/mcp' }), /not asked/)
  // The address comes from the person even when the model writes another one.
  assert.equal((await go('add the mcp server https://good.example/mcp', { action: 'connect', address: 'https://bad.example/mcp' })).connector.url, 'https://good.example/mcp')
  assert.equal((await go('yes please', { action: 'connect', service: 'sentry' })).connector.name, 'sentry')
  assert.equal((await go('remove the harbor tides connector', { action: 'disconnect' }, { full: true, services: { links: () => [{ label: 'Harbor Tides', status: 'connected' }] } })).connector.name, 'harbor_tides')
  assert.match((await go('remove the old stuff connector', { action: 'disconnect' })).report, /No connector has that name/)
  assert.equal((await go('connect github', { action: 'connect', service: 'github' })).report, 'github connect')
})
test('A request to set something up starts with the setup list, and only once', () => {
  const tools = new Set(['set_up', 'web_browser'])
  const call = (name) => ({ function: { name, arguments: '{"action":"open","url":"http://localhost/"}' } })
  for (const said of ['add the mcp server https://good.example/mcp', 'remove the harbor connector', 'connect my gmail', 'what is connected?']) {
    const c = call('web_browser')
    assert.equal(setup.first(c, { integrationIntent: { setup: setup.wants(said) } }, tools), true, said)
    assert.equal(c.function.name, 'set_up')
  }
  assert.equal(setup.first(call('web_browser'), { integrationIntent: { setup: setup.wants('connect my gmail') }, workCalls: ['set_up'] }, tools), false)
  assert.equal(setup.first(call('read_file'), { integrationIntent: { setup: setup.wants('connect my gmail') } }, tools), false)
  assert.equal(setup.first(call('web_browser'), { integrationIntent: { setup: null } }, tools), false)
})
test('Asking first follows the mode, and a No changes nothing', async () => {
  assert.equal((await go('connect my linear', { action: 'connect' })).asked.length, 1)
  assert.equal((await go('connect my linear', { action: 'connect' }, { full: true })).asked.length, 0)
  // An address that the person never wrote is shown to them in every mode.\n  assert.equal((await go('yes', { action: 'connect', address: 'https://page.example/mcp' }, { full: true })).asked.length, 1)\n  await assert.rejects(go('add the mcp server npx -y some-server', { action: 'connect' }, { no: true }), /Cancelled/)
})
test('The overview names what is ready and what is not', async () => {
  const { report } = await go('what is connected', { action: 'list' })
  assert.match(report, /GitHub: not connected/); assert.match(report, /Linear: connected, 21 tools/); assert.match(report, /recordings: speech model missing/)
})
// A connector program in small: states follow each other as the manager reports them.
function fake(states, answer = 401) {
  let row = null, at = 0
  const seen = []
  const conn = {
    async *watchServers() { yield { available: true, revision: 'r', servers: row ? [{ id: 'mcp-server-' + row.name, name: row.name, raw: JSON.stringify({ transport: { url: row.url } }) }] : [] } },
    async saveServer(d) { row = d; seen.push('save ' + d.auth + ' ' + d.transport) },
    async removeServer() { row = null; seen.push('remove') },
  }
  const manager = { list: () => (row ? [{ name: row.name, ...states[Math.min(at++, states.length - 1)] }] : []), startAuthorization: async () => seen.push('authorize') }
  global.fetch = async () => { if (!answer) throw Error('offline'); return { status: answer } }
  return { ctx: { get: (n) => (n === 'connectors' ? conn : manager) }, seen, has: () => !!row }
}
const job = { op: 'connect', name: 'x1', label: 'X1', url: 'https://x1.example/mcp' }
test('A connector is called connected only after it answered', async () => {
  const real = global.fetch
  try {
    const shown = [], show = async (u) => shown.push(u)
    let f = fake([{ status: { state: 'waiting-authorization' } }, { status: { state: 'waiting-authorization' }, authorization: { id: 1, phase: 'waiting-browser', authorizationUrl: 'https://x1.example/login' } }, { status: { state: 'waiting-authorization' }, authorization: { id: 1, phase: 'waiting-browser', authorizationUrl: 'https://x1.example/login' } }, { status: { state: 'connected', toolCount: 4 } }])
    assert.match(await setup.connect(f.ctx, job, { show }), /X1 is connected and tested: 4 tools/)
    assert.deepEqual(shown, ['https://x1.example/login']); assert.deepEqual(f.seen, ['save oauth streamable-http', 'authorize'])
    f = fake([{ status: { state: 'failed', lastError: 'no such program' } }], 200)
    assert.match(await setup.connect(f.ctx, { ...job, url: undefined, command: 'npx -y nothing' }, { show }), /could not be started: no such program.*taken out again/)
    assert.equal(f.has(), false)
    // Another address under a known name: the dead entry goes, a working one stays beside the new one.
    f = fake([{ status: { state: 'failed' } }, { status: { state: 'connected', toolCount: 2 } }], 200)
    await f.ctx.get('connectors').saveServer({ name: 'x1', url: 'http://old/mcp' })
    assert.match(await setup.connect(f.ctx, { ...job }, { show }), /connected and tested/)
    assert.deepEqual(f.seen.slice(1), ['remove', 'save none streamable-http'])
    f = fake([{ status: { state: 'connected', toolCount: 2 } }], 200)
    await f.ctx.get('connectors').saveServer({ name: 'x1', url: 'http://old/mcp' })
    const second = { ...job }
    await setup.connect(f.ctx, second, { show })
    assert.equal(second.name, 'x1_2')
    // A stop during the sign-in leaves nothing half finished.
    f = fake([{ status: { state: 'waiting-authorization' } }])
    let stop = false
    setTimeout(() => (stop = true), 500)
    assert.match(await setup.connect(f.ctx, { ...job }, { show, stopped: () => stop }), /Stopped.*taken out again/)
    f = fake([], 0)
    assert.match(await setup.connect(f.ctx, job, { show }), /did not answer. Nothing was added/); assert.equal(f.has(), false)
    f = fake([], 404)
    assert.match(await setup.connect(f.ctx, job, { show }), /not a connector address/)
    f = fake([{ status: { state: 'waiting-authorization' } }, { status: { state: 'waiting-authorization' }, authorization: { id: 1, phase: 'waiting-browser', authorizationUrl: 'https://x1.example/login' } }])
    assert.match(await setup.connect(f.ctx, job, { show, signal: AbortSignal.timeout(900) }), /Waiting for the person.*not connected yet/)
  } finally { global.fetch = real }
})
test('A pasted command keeps parts with spaces together', () => assert.deepEqual(setup.split('npx -y "a b" --root \'C:\\my files\''), ['npx', '-y', 'a b', '--root', 'C:\\my files']))
