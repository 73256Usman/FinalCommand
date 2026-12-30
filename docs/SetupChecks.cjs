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
// A service that only stands beside the word account is no wish to connect it, least of all one to remove it.
test('Work on a file and a question leave the connections alone', () => {
  for (const said of ['Remove the Notion account line from invoice.xlsx', 'Delete the Linear accounts from members.csv', 'Remove the closed Stripe accounts from members.csv', 'Remove the Stripe payments from the table', 'Delete the Notion account rows in my sheet', 'Remove Linear and Asana from the comparison', 'Set up a budget table for my Asana account costs',
    'Is the Slack account limit still 90 days of history? Look it up on the web.', 'Check how many Dropbox accounts a family plan has', 'Is YouTube Premium cheaper with a student account?', 'Show me which Stripe account fees apply in Germany', 'Add my Notion connection details to notes.md', 'What does my Dropbox account cost?', 'Is my LinkedIn account worth paying for?', 'Is Stripe set up as a company in Ireland?', 'Remove Stripe because it is listed twice', 'Remove Slack, Teams and Discord from the comparison table', 'Remove Stripe, it is not used, from the sheet', 'Remove the Notion login line from the page', 'Remove old Stripe accounts from the list']) assert.equal(setup.wants(said), null, said)
  for (const [said, want] of Object.entries({ 'disconnect my notion account': 'disconnect notion', 'remove notion': 'disconnect notion', 'please disconnect linear again, thanks': 'disconnect linear', 'Sign me out of Slack now.': 'disconnect slack', 'unlink Asana from FinalCommand': 'disconnect asana', 'remove the stripe connection': 'disconnect stripe', 'is my slack account connected?': 'status slack', 'get my notion account set up': 'connect notion', 'connect my notion and put the tasks into tasks.xlsx': 'connect notion', 'disconnect my notion and tell me when it is done': 'disconnect notion', 'add the mcp server https://tools.example.org/mcp and test it with a.json': 'connect tools_example', 'remove the notion connector, it is no longer in my list.md': 'disconnect notion',
    'add my work gmail account': 'connect gmail', 'remove my old notion account': 'disconnect notion', 'remove notion because i never use it': 'disconnect notion', "remove notion, i don't need it any more": 'disconnect notion', 'remove the canva connection it is not needed': 'disconnect canva', 'remove access to linear': 'disconnect linear', 'link my gmail and send report.pdf to Ana': 'connect gmail',
    'is gmail set up?': 'status gmail', 'which github account am i signed in with': 'status github', 'is the notion account still linked?': 'status notion', 'check my slack account and tell me if it works': 'status slack' }))
    { const w = setup.wants(said); assert.equal(w && w.op + ' ' + w.id, want, said) }
})
test('A word about oneself may stand before the order', () => {
  for (const [said, want] of Object.entries({ 'I have a new mailbox, connect my gmail': 'connect gmail', 'My trial is over. Please remove Notion.': 'disconnect notion', 'We moved to Slack; set up Slack please': 'connect slack', 'I got a new PC, is my gmail still connected?': 'status gmail' }))
    { const w = setup.wants(said); assert.equal(w && w.op + ' ' + w.id, want, said) }
  for (const said of ['I am not sure, what happens if I disconnect Notion?', 'I made a table, remove the Stripe payments from it', 'We use both at work, connect Notion to Slack for me with a script', 'My notes are done, add Slack to the list of tools', "I tried it all, sign in to Gmail still fails", 'I got this error. Connect to GitHub: connection refused'])
    assert.equal(setup.wants(said), null, said)
})
test('Project search is built and switched on', async () => {
  const fs = require('node:fs'), path = require('node:path'), top = fs.realpathSync.native(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fc-setup-'))), home = path.join(top, 'app', 'data', 'harness'), folder = path.join(top, 'flat')
  try {
    for (const d of [home, folder]) fs.mkdirSync(d, { recursive: true })
    fs.writeFileSync(path.join(folder, 'a.md'), 'The rent is due on Friday.')
    const p = { id: 'p1', title: 'Flat', folder }, more = { services: { home, project: () => p } }
    assert.match((await go('turn on project search', { action: 'connect', service: 'project search' }, more)).report, /ready for "Flat"/)
    assert.match(JSON.stringify(await require('../app/project-sources.cjs').run(home, p, { mode: 'auto', query: 'when is the rent due' })), /Friday/)
  } finally { fs.rmSync(top, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) }
})
test('Ordinary questions and texts never start a setup', () => {
  for (const said of ['what is a github account and do i need one for my small shop?', 'What are good train connections from Berlin to Munich on a Friday evening?', 'Is my LinkedIn account visible to my boss if I set it to private?', 'Can you write a short text to tell the parents that the wifi is connected again', 'what does it mean to feel connected to nature?', 'How is the brain connected to the spinal cord?', 'Can you check if two events in my story are connected?', 'Which pipes are connected to the boiler in a normal house?',
    'add a joke to my wedding speech about the cat', "help me set up a speech for my dad's retirement", 'Can you remove the voice part from this poem please', 'write a mail to a customer, his outlook account was hacked and he is worried', 'I want to delete my facebook and reddit account, what do i lose', 'Draft a reply to dropbox: please close our business account and delete all data', 'Write a letter to Notion that they delete my account', 'Delete the Stripe account section in our handbook',
    'What is a connector in plumbing?', 'Which connectors do I need for a 50mm hose', 'is a usb c connector stronger than micro usb', 'list 10 famous connections between chess and mathematics', 'Is there a connection between sleep and weight?', 'what is the connection between romeo and tybalt', 'What should i put on my youtube account banner', 'turn off the lights in the story and add a scary voice', 'the recording is ready, write a text to the client that he can download it',
    'add a backup singer to the band list', 'turn on the backup lights - write a sign for that', 'Please add a voice line to my poem', 'Which countries are connected by the Channel Tunnel?', 'What is the best Notion alternative for a set up with two people?', 'add slack to the list of tools we use', 'remove youtube from the footer', 'remove the connector from the wiring diagram', 'set up a backup for our server', 'Add vision and mission to the page', 'translate this: please connect your Gmail account', 'install a wordpress plugin for youtube', 'what does the notion integration cost?', 'are our train connections still working on sunday?', 'add a link to youtube', 'set up a trello board for my wedding', 'add linear regression to the sheet', 'remove the linear term', 'add stripe pattern to the dress', 'check if notion is connected to the story of the page', 'why is the slack rope not connected'])
    assert.equal(setup.wants(said), null, said)
  const still = { 'turn on dictation': 'connect recordings', 'enable speech recognition please': 'connect recordings', 'set up a backup of my chats': 'connect backup', 'turn on backups': 'connect backup', 'is vision working?': 'status pictures', 'set up project search for this folder': 'connect project_search', 'is my github connected?': 'status github', 'is the linear connector working?': 'status linear', 'disconnect my account from notion': 'disconnect notion', 'connect my notion to this app': 'connect notion', 'what services are connected': 'list undefined', 'show me my connections': 'list undefined', 'is the harbor connector still working?': 'status undefined',
    'add notion as a connector': 'connect notion', 'add slack to my accounts': 'connect slack', 'remove slack in settings': 'disconnect slack', 'turn on transcription of recordings': 'connect recordings', 'am i connected to github': 'status github', 'are you connected to notion?': 'status notion', 'check if notion is connected': 'status notion', 'can you check if my gmail is connected?': 'status gmail', 'do i have github connected?': 'status github', 'why is notion not connected': 'status notion', 'check my notion connection': 'status notion',
    'show connected services': 'list undefined', 'show connected accounts': 'list undefined', 'what integrations do you support': 'list undefined', 'which mcp servers are configured': 'list undefined', 'check the status of my connections': 'list undefined', 'show me the connectors that are active': 'list undefined' }
  for (const [said, want] of Object.entries(still)) { const w = setup.wants(said); assert.equal(w && w.op + ' ' + w.id, want, said) }
  const began = Date.now()
  setup.wants('delete from accs where id = 1\n'.repeat(20000))
  assert.ok(Date.now() - began < 1000, 'A long paste does not stop the app')
})
test('An order begins the message and holds only known words', () => {
  for (const said of ['What happens if I disconnect my Notion?', "I can't log in to Gmail on my phone, what should I do?", 'Do not connect to GitHub.', 'Create a landing page and add Stripe.', 'Add Stripe to this app', 'Is my app connected to Supabase?', 'Remove the stripe', 'Link my GitHub and LinkedIn in the footer', 'Connect Notion to the story about productivity', 'Show me my LinkedIn connections', 'delete my notion account',
    'delete the recordings', 'What is on the recording?', 'help me set up my speech', 'set up a backup for this folder'])
    assert.equal(setup.wants(said), null, said)
  for (const [said, want] of Object.entries({ 'connect my notion and remove the old tasks': 'connect notion', 'yes, connect my notion': 'connect notion', 'connect my gmail and outlook': 'connect gmail', 'log into my slack workspace': 'connect slack', 'remove the connection to slack': 'disconnect slack', 'thanks! is my notion connected now?': 'status notion', 'is the harbor connector set up?': 'status undefined', 'does the harbor connector work?': 'status undefined' }))
    { const w = setup.wants(said); assert.equal(w && w.op + ' ' + w.id, want, said) }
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
// A tool that comes for one message and goes for the next changes the beginning of the prompt, and then the model reads the whole chat again.
test('A message that begins with "Okay" leaves the list of tools as it was', () => {
  const { route } = require('../app/work-connectors.cjs'), tool = (name) => ({ type: 'function', function: { name, parameters: { type: 'object', properties: {} } } })
  const U = (content) => ({ role: 'user', content }), A = (content, name) => ({ role: 'assistant', content, ...(name && { tool_calls: [{ id: 'c1', type: 'function', function: { name, arguments: '{}' } }] }) }), T = { role: 'tool', tool_call_id: 'c1', content: 'Done.' }
  const offered = (...messages) => { const body = { tools: ['read', 'research_web', 'set_up', 'compose_email'].map(tool), messages: [{ role: 'system', content: 'Rules.' }, ...messages] }; route(body, {}, messages.at(-1).content, []); return body.tools.map((t) => t.function.name).slice(2).join(' ') }
  const before = [U('open a new tab and go onto scorebook.gg'), A('I opened scorebook.gg. It shows the tier list.')]
  for (const said of ['Okay, now go search for a gamer tag called kite 00 #4884', 'Yes, that one. Now scroll down', 'Sure, and what is the weather today?', 'ok', 'Yeah so tell me a joke', 'go search for a gamer tag']) assert.equal(offered(...before, U(said)), '', said)
  // A yes to an offer still counts, and so does the wish itself.
  for (const last of ['Your Notion is not connected yet. Shall I connect it?', 'Do you want me to set it up for you?', 'I can turn on project search. Should I?', 'You are not signed in. Should I sign you in to Gmail?', 'Shall I install the connector?'])
    for (const said of ['yes please', 'Okay', 'sure, go ahead', 'do it']) assert.equal(offered(U('show my notes'), A(last), U(said)), 'set_up', last + ' ' + said)
  // An offer has many words, and undoing something is one as well.
  for (const last of ['Google Drive is not connected yet. Shall I open the setup for it?', 'GitHub is not signed in on this PC. Shall I open the login page?', 'Project search is off. Shall I activate it?', 'Project search is off. Shall I switch it on?', 'Shall I add your GitHub account?', 'Gmail has not been authorized. Would you like me to open the window where you can authorize it?',
    'Voice input needs a file of 180 MB. Should I download it now?', 'Shall I register the MCP server you named?', 'Shall I get your calendar hooked up to the app?', 'Should I remove Notion and its sign-in from the app?', 'Do you want me to turn off voice control now?', 'Do you want me to make a backup of all chats now?', 'Do you want me to sign you out of GitHub?',
    'Not yet. I can add Notion as a service, a window opens where you allow it. Shall I?', 'Linear has to be authorised first. Shall I start that?']) assert.equal(offered(U('show my notes'), A(last), U('yes')), 'set_up', last)
  // The same words are said of rows, files and pages.
  for (const last of ['Here is the link: https://example.org. Shall I open it?', 'The flight has two connections. Shall I look for a direct one?', 'Should I remove the last row of the table?', 'Shall I add a heading to the page?', 'Shall I download the picture?', 'Do you want me to start with the first chapter?']) assert.equal(offered(U('show my notes'), A(last), U('yes')), '', last)
  // They are also said of roads, chapters and passwords. A question about something else is the one that the "yes" belongs to.
  for (const said of ['Okay, set up a table with the days as columns', 'Yes, connect the two paragraphs with a better transition', 'Sure, link the first chapter to the last one', 'Okay I log in and it says wrong password, why?', 'ok set the timer up for ten minutes']) assert.equal(offered(U('write a text'), A('Here is the text.'), U(said)), '', said)
  for (const last of ['Both roads connect in the village and then lead to the lake. Do you want a map of the way?', 'Log in to the site first, then open "Orders". Shall I write the mail to the shop?', 'To play, both players set up the board with sixteen pieces. Shall we start?', 'I could not find a calendar. Do you want me to add the row to the table?']) assert.equal(offered(U('show my notes'), A(last), U('yes')), '', last)
  for (const last of ['I am not connected to Outlook yet. Should I do that now?', 'Notion needs an access key. Do you have one?', 'GitHub is ready to be paired. Continue?', 'You have no mail account here. I can add one if you like.', 'Do you want to back up your chats now?', 'Möchtest du, dass ich dein Google Konto verbinde?']) assert.equal(offered(U('show my notes'), A(last), U('yes')), 'set_up', last)
  assert.equal(offered(U('what stands in my Notion?'), A('I cannot see your Notion.'), U('okay, connect it then')), 'set_up')
  // The wish can follow the yes, and an answer to a question can stand between the offer and the yes.
  for (const said of ['yes, and connect my gmail', 'Yes. Set up my calendar as well']) assert.equal(offered(U('write a poem'), A('Shall I write it?'), U(said)), 'set_up', said)
  const asks = [U('what is on today?'), A('Your calendar is not connected. Shall I connect it?'), U('What would that allow?')]
  assert.equal(offered(...asks, A('The app could then read your dates. Shall I go on?'), U('yes')), 'set_up'); assert.equal(offered(...asks, A('The app could then read your dates.'), U('ok do it')), 'set_up')
  assert.equal(offered(...asks, A('The app could then read your dates. Do you want a list of what else it can read?'), U('yes')), '')
  assert.equal(offered(U('connect my notion')), 'set_up'); assert.equal(offered(U('write an email to bob@example.com')), 'compose_email')
  // What was used stays, whatever the next message is about.
  assert.equal(offered(U('connect my notion'), A(null, 'set_up'), T, A('It is connected.'), U('tell me a joke')), 'set_up')
  assert.equal(offered(U('write an email to bob@example.com'), A(null, 'compose_email'), T, A('The draft is open.'), U('thanks')), 'compose_email')
  // It is not what the app takes by itself for another request then.
  const { can } = require('../app/required-call.cjs')
  if (can) { assert.equal(can('set_up', 'tell me a joke'), false); assert.equal(can('set_up', 'connect my notion'), true); assert.equal(can('set_up', 'yes please'), true) }
})
test('Asking first follows the mode, and a No changes nothing', async () => {
  assert.equal((await go('connect my linear', { action: 'connect' })).asked.length, 1)
  assert.equal((await go('connect my linear', { action: 'connect' }, { full: true })).asked.length, 0)
  assert.equal((await go('remove the linear connector', { action: 'disconnect' }, { full: true })).asked.length, 1, 'A connector goes with its sign-in, so this is asked in every mode')
  // An address that the person never wrote is shown to them in every mode.
  assert.equal((await go('yes', { action: 'connect', address: 'https://page.example/mcp' }, { full: true })).asked.length, 1)
  await assert.rejects(go('add the mcp server npx -y some-server', { action: 'connect' }, { no: true }), /Cancelled/)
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
