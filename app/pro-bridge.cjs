'use strict'
// Private stdio clients. A Work request receives a curated action, never a raw protocol channel.
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { spawn } = require('node:child_process')
const { createInterface } = require('node:readline')
const base = path.resolve(__dirname, '..'),
  root = path.join(base, 'runtime', 'integrations')
const bin = (...p) => path.join(root, ...p)
const node = path.join(base, 'runtime', 'harness', 'node.exe')
const chrome = bin('browsers', 'chromium-1259', 'chrome-win64', 'chrome.exe')
const driver = path.join(__dirname, 'pro-files.py')
const py = bin('py', 'python.exe'),
  symbols = bin('symbols', 'python.exe')
const jobs = new Set()
function stop() {
  for (const child of jobs) {
    child.stdin?.end()
    child.kill()
  }
}
function environment(dir) {
  const e = {
    USERPROFILE: dir,
    HOME: dir,
    TMP: dir,
    TEMP: dir,
    APPDATA: dir,
    LOCALAPPDATA: dir,
    PROGRAMDATA: dir,
    HF_HOME: dir,
    XDG_CACHE_HOME: dir,
    XDG_CONFIG_HOME: dir,
    SERENA_HOME: path.join(dir, 'serena'),
    TESSDATA_PREFIX: bin('tessdata'),
    OMP_THREAD_LIMIT: '2',
    POLARS_MAX_THREADS: '2',
    MKL_NUM_THREADS: '1',
    MPLCONFIGDIR: dir,
    NUMEXPR_NUM_THREADS: '1',
    OMP_NUM_THREADS: '2',
    OPENBLAS_NUM_THREADS: '1',
    NO_COLOR: '1',
    DO_NOT_TRACK: '1',
    NO_PROXY: 'localhost,127.0.0.1',
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONUTF8: '1',
    CHROME_DEVTOOLS_MCP_NO_USAGE_STATISTICS: 'true',
    CHROME_DEVTOOLS_MCP_NO_VERSION_CHECK: 'true',
    PLAYWRIGHT_BROWSERS_PATH: bin('browsers'),
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1',
  }
  for (const k of [
    'SystemRoot',
    'WinDir',
    'ComSpec',
    'SystemDrive',
    'PROCESSOR_ARCHITECTURE',
    'NUMBER_OF_PROCESSORS',
    'PATHEXT',
    'OS',
    'ProgramFiles',
    'ProgramFiles(x86)',
    'ProgramW6432',
    'USERNAME',
  ])
    if (process.env[k]) e[k] = process.env[k]
  e.Path = [
    path.dirname(node),
    path.join(base, 'runtime/git/cmd'),
    path.join(process.env.SystemRoot, 'System32'),
    process.env.SystemRoot,
  ].join(';')
  return e
}
function local(dir, executable, args, { signal, env = {}, input = '', timeout = 65000, accept = [0] } = {}) {
  return new Promise((resolve, reject) => {
    const c = spawn(executable, args, {
      cwd: dir,
      env: { ...environment(dir), ...env },
      windowsHide: true,
      stdio: 'pipe',
      signal,
    })
    jobs.add(c)
    let data = [],
      len = 0,
      failed = false
    const timer = setTimeout(() => {
      failed = true
      c.kill()
    }, timeout)
    c.stdin.on('error', () => {})
    c.stdin.end(input)
    c.stdout.on('data', (b) => {
      len += b.length
      if (len > 12e6) {
        failed = true
        c.kill()
      } else data.push(b)
    })
    c.stderr.resume()
    c.once('error', () => {
      reject(
        Error(
          signal?.aborted ? 'Request stopped.' : 'The local helper could not start. Check the installation.',
        ),
      )
    })
    c.once('close', (code) => {
      jobs.delete(c)
      clearTimeout(timer)
      if (failed || !accept.includes(code))
        return reject(
          Error(
            failed
              ? 'The local tool reached its time or output limit.'
              : 'The helper could not complete this request. Check the file or network connection.',
          ),
        )
      try {
        resolve(JSON.parse(Buffer.concat(data).toString('utf8')))
      } catch {
        reject(Error('No readable tool result.'))
      }
    })
  })
}
async function scratch(cb) {
  if (os.freemem() < 750 * 1024 ** 2) throw Error('Free some memory before starting another tool.')
  const temp = path.join(base, 'data', 'temp')
  require('./recovery.cjs').checkSpace(base, 64 * 1024 ** 2)
  fs.mkdirSync(temp, { recursive: true })
  const dir = fs.mkdtempSync(path.join(temp, 'pro-'))
  try {
    return await cb(dir)
  } finally {
    if (path.dirname(dir) === temp && /^pro-[\w-]+$/.test(path.basename(dir)))
      await fs.promises
        .rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
        .catch(() => {})
  }
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
async function mcp(dir, kind, options, run) {
  const { signal, proxy, project, trace } = options
  if ((kind === 'playwright' || kind === 'devtools' || kind === 'serena') && os.freemem() < 1500 * 1024 ** 2)
    throw Error('Free more system memory before starting the browser or language server.')
  let executable = node,
    args,
    extra = {}
  if (kind === 'context7') args = [bin('js/node_modules/@upstash/context7-mcp/dist/index.js')]
  else if (kind === 'github') {
    executable = bin('bin/github/github-mcp-server.exe')
    args = [
      'stdio',
      '--read-only',
      '--tools',
      'list_issues,list_pull_requests,actions_list',
      '--content-window-size',
      '6000',
    ]
    const value = await require('./git-runtime.cjs')
      .runHub(['auth', 'token', '--hostname', 'github.com'])
      .catch(() => null)
    if (!value?.trim()) throw Error('Connect GitHub on this PC in Settings → Connectors first.')
    extra.GITHUB_PERSONAL_ACCESS_TOKEN = value.trim()
  } else if (kind === 'serena') {
    executable = symbols
    args = [
      '-B',
      driver,
      'symbols',
      'start-mcp-server',
      '--transport',
      'stdio',
      '--agent-interface',
      'tools',
      '--enable-web-dashboard',
      'false',
      '--enable-gui-log-window',
      'false',
      '--open-web-dashboard',
      'false',
      '--project',
      project,
      '--log-level',
      'ERROR',
      '--tool-timeout',
      '50',
    ]
  } else if (kind === 'playwright' || kind === 'devtools') {
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(proxy)) throw Error('Browser isolation is unavailable.')
    const switches = [
      '--disable-background-networking',
      '--disable-extensions',
      '--disable-sync',
      '--no-first-run',
      '--disable-component-update',
      '--disable-gpu',
      '--disable-quic',
      '--disable-features=OptimizationHints,MediaRouter',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      '--proxy-server=' + proxy,
      '--proxy-bypass-list=<-loopback>',
    ]
    if (kind === 'playwright') {
      const config = path.join(dir, 'pw.json')
      fs.writeFileSync(
        config,
        JSON.stringify({
          browser: {
            browserName: 'chromium',
            isolated: true,
            launchOptions: { headless: true, executablePath: chrome, args: switches, chromiumSandbox: true },
            contextOptions: { acceptDownloads: false, permissions: [], serviceWorkers: 'block' },
          },
          outputDir: dir,
          images: 'omit',
        }),
      )
      args = [
        bin('js/node_modules/@playwright/mcp/cli.js'),
        '--config',
        config,
        '--headless',
        '--isolated',
        '--image-responses',
        'omit',
      ]
    } else {
      args = [
        bin('js/node_modules/chrome-devtools-mcp/out/Default/gen/src/bin/chrome-devtools-mcp.js'),
        '--headless',
        '--isolated',
        '--executable-path=' + chrome,
        '--no-usage-statistics',
        '--no-performance-crux',
        '--no-category-emulation',
        ...switches.map((v) => '--chrome-arg=' + v),
      ]
    }
  } else throw Error('Unknown integration.')
  signal?.throwIfAborted()
  const child = spawn(executable, args, {
    cwd: dir,
    env: { ...environment(dir), ...extra },
    windowsHide: true,
    stdio: 'pipe',
  })
  jobs.add(child)
  const sending = new Map()
  let serial = 0,
    ended = false
  const finish = () => {
    ended = true
    jobs.delete(child)
    for (const { reject } of sending.values()) reject(Error(kind + ' closed before completing its request.'))
    sending.clear()
  }
  child.once('error', finish)
  child.once('close', finish)
  child.stdin.on('error', () => {})
  const rl = createInterface({ input: child.stdout, crlfDelay: Infinity })
  const out = (p) => {
    if (!ended && !child.stdin.destroyed && !child.stdin.writableEnded)
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...p }) + '\n')
  }
  rl.on('line', (line) => {
    if (line.length > 12e6) {
      child.kill()
      return
    }
    let v
    try {
      v = JSON.parse(line)
    } catch {
      return
    }
    if (v.method && v.id != null) {
      if (v.method === 'ping') out({ id: v.id, result: {} })
      else if (v.method === 'roots/list') out({ id: v.id, result: { roots: [] } })
      else out({ id: v.id, error: { code: -32601, message: 'Method not available.' } })
      return
    }
    const pending = sending.get(v.id)
    if (!pending) return
    sending.delete(v.id)
    if (v.error) {
      if (trace && kind !== 'github') trace(String(v.error.message).slice(0, 260))
      pending.reject(Error(kind + ' rejected the request. Check the action and inputs.'))
    } else pending.resolve(v.result)
  })
  if (trace && kind !== 'github')
    child.stderr.on('data', (chunk) => trace(chunk.toString('utf8').slice(-390)))
  else child.stderr.resume()
  const interrupt = () => {
    child.stdin.end()
    for (const { reject } of sending.values()) reject(Error('Request stopped.'))
    sending.clear()
  }
  signal?.addEventListener('abort', interrupt, { once: true })
  function ask(method, params) {
    if (ended || signal?.aborted) throw Error('Request stopped.')
    return new Promise((resolve, reject) => {
      const id = ++serial,
        timer = setTimeout(() => {
          sending.delete(id)
          reject(Error(kind + ' did not answer in time.'))
        }, 63000)
      sending.set(id, {
        resolve: (v) => {
          clearTimeout(timer)
          resolve(v)
        },
        reject: (e) => {
          clearTimeout(timer)
          reject(e)
        },
      })
      out({ id, method, params })
    })
  }
  try {
    await ask('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'FinalCommand', version: '1.0.0' },
    })
    out({ method: 'notifications/initialized', params: {} })
    const list = (await ask('tools/list', {})).tools || []
    const call = async (name, params) => {
      if (!list.some((x) => x.name === name)) throw Error(kind + ' does not advertise ' + name + '.')
      const result = await ask('tools/call', { name, arguments: params })
      const content = (result.content || [])
        .filter((x) => x.type === 'text')
        .map((x) => x.text)
        .join('\n')
      if (result.isError) {
        if (trace && kind !== 'github') trace(content.slice(0, 250))
        throw Error(kind + ' could not complete this action. Check access, network and available inputs.')
      }
      return { content, data: result.structuredContent }
    }
    return await run({ list, call })
  } finally {
    signal?.removeEventListener('abort', interrupt)
    child.stdin.end()
    for (let i = 0; i < 16 && !ended; i++) await pause(100)
    if (!ended) child.kill()
    rl.close()
  }
}
module.exports = { bin, py, driver, chrome, root, local, scratch, mcp, stop }
