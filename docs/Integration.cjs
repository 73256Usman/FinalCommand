// Isolated portable harness checks. No real chats, network services or accelerator required.
const fs = require('node:fs'),
  path = require('node:path'),
  http = require('node:http')
const { Engine, at, plan } = require('../app/engine.cjs')
const { Bridge } = require('../app/provider.cjs')
const { prepare } = require('../app/portable.cjs')
const tmp = fs.mkdtempSync(at('data', 'temp', 'checks-'))
let n = 0
const check = (v, name) => {
  if (!v) throw Error(name)
  console.log('PASS  ' + name)
  n++
}
const h = {
  logical: 12,
  totalRam: 32768,
  freeRam: 14000,
  battery: false,
  gpu: { type: 'cuda', free: 9700, id: 'CUDA0' },
}
const o = { mode: 'work', quant: 'auto', backend: 'auto', ctx: 32768, level: 2, max: 4096, idle: 10 }
const eng = new Engine(
  () => {},
  () => false,
)
const cwd = path.join(tmp, 'workspace', 'Projects', 'General')
const lab = path.join(tmp, 'workspace', 'Projects', 'Sample')
const home = path.join(tmp, 'profile'),
  storage = path.join(home, 'storages', 'workspace.json')
const mock = http.createServer()
let bridge
async function run() {
  const { route } = require('../app/routing.cjs')
  const fixture = (content, calls = []) => ({
    messages: [
      { role: 'user', content },
      { role: 'assistant', tool_calls: calls.map((name) => ({ function: { name } })) },
    ],
    tools: ['read_file', 'write_file', 'list_agents'].map((name) => ({ function: { name } })),
  })
  for (const text of [
    'Hello',
    'Remember my tag',
    'Explain a security policy',
    'What was my tag?',
    'Give a short explanation of timestamps',
  ])
    check(route(fixture(text)) === 'chat', 'Direct response for ' + text)
  for (const text of [
    'read_file sample.txt',
    'Create a file called A.md',
    'Review the attached log',
    'Build a parser',
  ]) {
    const f = fixture(text)
    check(route(f, 'work') === 'work' && f.tools.length === 2, 'Work tools for ' + text)
  }
  check(route(fixture('Read file'), 'chat') === 'chat', 'Chat only override')
  check(route(fixture('Go ahead'), 'work') === 'work', 'Work mode enabled')
  check(
    route(fixture('Work', ['a', 'b', 'a', 'b', 'a', 'b', 'a']), 'work') === 'limited',
    'Stop repeated tool requests',
  )
  check(
    route(fixture('Work', Array.from({ length: 64 }, (_, i) => 'c' + i)), 'work') === 'work',
    'A long job is not cut off after 64 tool calls',
  )

  for (const [ram, vram, battery, want] of [
    [14500, 9500, false, 'Q6_K'],
    [14500, 7800, false, 'Q4_K_M'],
    [14200, 9900, true, 'Q4_K_M'],
    [5300, 9700, false, 'Q4_K_M'],
    [11500, 0, false, 'Q4_K_M'],
  ]) {
    const c = plan({ ...h, battery, freeRam: ram, gpu: { ...h.gpu, free: vram } }, o)
    check(c.quant === want && c.ctx === 32768, '32K auto profile ' + [ram, vram, battery].join(' / '))
  }
  eng.scan = async () => h
  eng.cards = async () => [{ type: 'vulkan', id: 'Vulkan0', name: 'Test card', uma: false, free: 9000, total: 10240 }]
  let history = []
  eng.boot = async (_v, c) => {
    history.push(c.backend + c.quant)
    if (c.backend !== 'cpu') throw Error('Simulated driver failure')
    eng.proc = { kill() {} }
  }
  // Only the driver simulation gets a deterministic memory source. The CPU
  // fallback takes a second reading after simulated device failures.
  const os = require('node:os')
  const originalFree = os.freemem
  try {
    os.freemem = () => 1024 * 1024 * 1024
    await require('node:assert/strict').rejects(eng.load(o), /Low free memory/)
    check(!eng.state.loaded && !eng.proc && !history.some(x => x.startsWith('cpu')), 'Low memory stops a simulated fallback before the CPU worker starts')
    eng.stop()
    history = []
    os.freemem = () => h.freeRam * 1024 * 1024
    await eng.load(o)
  } finally {
    os.freemem = originalFree
  }
  check(
    eng.state.loaded && /^cudaQ6_K,cudaQ6_K,cudaQ4_K_M,cudaQ4_K_M,(vulkanQ\w+),\1,cpuQ4_K_M$/.test(history.join(',')),
    'Device failure recovery through simpler settings, a smaller model, Vulkan, then CPU: ' + history,
  )
  eng.stop()
  fs.mkdirSync(cwd, { recursive: true })
  fs.mkdirSync(lab)
  fs.mkdirSync(path.dirname(storage), { recursive: true })
  const prior = 'X:\\FinalCommand\\workspace\\Projects\\'
  fs.writeFileSync(
    storage,
    JSON.stringify({
      tables: {
        workspaces: {
          a: { path: prior + 'General' },
          b: { path: prior + 'Sample' },
          c: { path: 'C:\\Other' },
        },
      },
      global: { defaultWorkspaceId: 'a' },
    }),
  )
  check(prepare(home, cwd) === 2, 'Rebase portable projects on drive letter change')
  const table = JSON.parse(fs.readFileSync(storage)).tables.workspaces
  check(
    table.a.path === cwd && table.b.path === lab && table.c.path === 'C:\\Other',
    'Keep external project unchanged',
  )
  check(!prepare(home, cwd), 'Restart is idempotent')
  let body
  mock.on('request', async (req, res) => {
    const buf = []
    for await (const part of req) buf.push(part)
    body = JSON.parse(Buffer.concat(buf))
    res.setHeader('Content-Type', 'application/json')
    res.end('{"status":"ok"}')
  })
  await require('../app/ports.cjs').listen(mock)
  eng.json = async (url) => (url === '/apply-template' ? { prompt: 'sample' } : { tokens: [0, 1] })
  eng.load = async () => {}
  eng.state = { ctx: 32768, loaded: true }
  eng.url = 'http://127.0.0.1:' + mock.address().port
  bridge = new Bridge(eng, () => o, home, cwd)
  await bridge.listen()
  const base = 'http://127.0.0.1:' + bridge.port,
    headers = { authorization: 'Bearer ' + bridge.token }
  check((await fetch(base + '/v1/models')).status === 401, 'Reject missing local key')
  check(
    (await fetch(base + '/v1/models', { headers: { ...headers, origin: 'https://example.org' } })).status ===
      401,
    'Reject cross-origin access',
  )
  check((await fetch(base + '/other', { headers })).status === 404, 'Reject unknown routes')
  check(!fs.readFileSync(bridge.file, 'utf8').includes(bridge.token), 'Key absent from provider patch')
  check(!bridge.env.OPENAI_API_KEY && !bridge.env.AWS_SECRET_ACCESS_KEY, 'No inherited cloud credentials')
  check(JSON.parse(fs.readFileSync(bridge.file, 'utf8')).find((r) => r.id === 'client-hmr')?.config.pollIntervalMs > 864e5, 'A program file that a backup or a sync program touches does not reload the chat page')
  const off = JSON.parse(fs.readFileSync(bridge.file, 'utf8')).filter((r) => r.disabled).map((r) => r.id)
  check(off.includes('tool-schedule') === off.includes('ui-schedule'), 'The page Automation tasks is only there together with its tool')
  for (const level of [0, 1, 2, 3]) {
    o.level = level
    const response = await fetch(base + '/v1/chat/completions', {
      headers,
      method: 'POST',
      body: JSON.stringify({
        model: 'local',
        messages: [{ role: 'user', content: 'test' }],
        max_tokens: level === 2 ? 1 : 9000,
        tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object', properties: {} } } }],
      }),
    })
    await response.text()
    check(
      response.ok && body.max_tokens === 4096 && body.model === 'FinalCommand' && body.tools.length === 1,
      'Translate model, cap output, preserve tools level ' + level,
    )
    check(
      body.chat_template_kwargs.enable_thinking === level > 0 &&
        body.reasoning_budget_tokens === [0, 512, 1536, 2048][level],
      'Reasoning budget level ' + level,
    )
  }
  // One notice takes the place of the one before it, so everything that was lost stands in one.
  const told = []
  bridge.onMemory = (t) => told.push(t)
  for (const f of ['project-notes.json', 'project-settings.json']) fs.writeFileSync(path.join(path.dirname(storage), f), '{')
  require('../app/projects.cjs').atomic(storage, { tables: { workspaces: { a: { path: cwd, title: 'General', sessionIds: ['s'] } } } })
  await (await fetch(base + '/v1/chat/completions', { headers: { ...headers, 'x-fc-session': 's' }, method: 'POST', body: JSON.stringify({ model: 'local', messages: [{ role: 'user', content: 'test' }] }) })).text()
  check(told.length === 1 && /project-notes\.json\.damaged.*project-settings\.json\.damaged/.test(told[0]), 'What was damaged is told once, in one notice: ' + told.join(' | '))
  check(!bridge.active && !eng.busy, 'Release generation lock')
  console.log(n + ' integration checks passed.')
}
run()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => {
    bridge?.close()
    mock.close()
    if (path.dirname(tmp) === at('data', 'temp') && path.basename(tmp).startsWith('checks-'))
      fs.rmSync(tmp, { recursive: true, force: true })
  })
