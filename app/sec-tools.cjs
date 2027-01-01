'use strict'
// Authorized Security Research & Portable CLI Workbench bridge (net_recon, sec_lab, sec_cli).
// Enforces scope.json on all active network/HTTP/CLI operations (including auto-parsed CLI flags),
// keeps all tool caches inside <FinalCommand>/data/cache/tools/, and bounds outputs via spill-to-disk.
const fs = require('node:fs'),
  path = require('node:path'),
  net = require('node:net')
const { execFile } = require('node:child_process')
const scopeGuard = require('./scope-guard.cjs')
const localTools = require('./local-tools.cjs')
const plat = require('./platform-env.cjs')

const root = path.resolve(__dirname, '..')
const pyExe = plat.pythonBin(root)
const secScript = path.join(root, 'runtime', 'python', 'fc_sec.py')
const secBinDir = path.join(root, 'runtime', 'sec')
const toolsBinDir = path.join(root, 'runtime', 'tools')
const toolCacheDir = path.join(root, 'data', 'cache', 'tools')

// Self-documenting manifest so even a 9B model knows exact categories, flags, and scope rules.
const TOOL_MANIFEST = {
  trivy: { category: 'vuln-scan', networkScoped: false, summary: 'Vulnerability, secret, IaC & SBOM scanner', example: ['fs', '--scanners', 'vuln,secret,misconfig', '.'] },
  grype: { category: 'vuln-scan', networkScoped: false, summary: 'SBOM & filesystem CVE vulnerability scanner', example: ['dir:.', '-o', 'json'] },
  'osv-scanner': { category: 'vuln-scan', networkScoped: false, summary: 'Google OSV open-source dependency scanner (sends the names and versions of all packages, private ones too, to osv.dev and deps.dev)', example: ['scan', 'source', '-r', '.'] },
  gitleaks: { category: 'secrets', networkScoped: false, summary: 'Fast git/directory hardcoded secret detector', example: ['detect', '--no-git', '--source', '.', '--report-format', 'json'] },
  trufflehog: { category: 'secrets', networkScoped: false, summary: 'Deep secret & credential scanner (found keys are never tried out at their service)', example: ['filesystem', '.', '--no-verification', '--no-update', '--json'] },
  yara64: { category: 'malware-yara', networkScoped: false, summary: 'VirusTotal YARA malware/binary pattern engine', example: ['-s', 'rules.yar', 'target.bin'] },
  yarac64: { category: 'malware-yara', networkScoped: false, summary: 'YARA rule compiler', example: ['rules.yar', 'rules.yarc'] },
  syft: { category: 'sbom', networkScoped: false, summary: 'SBOM generator for directories & packages', example: ['dir:.', '-o', 'json'] },
  nuclei: { category: 'vuln-active', networkScoped: true, summary: 'Template-based vulnerability scanner (scope.json enforced)', example: ['-u', 'http://127.0.0.1:8080', '-silent'] },
  dnsx: { category: 'recon-dns', networkScoped: true, summary: 'Multi-record DNS resolver & validator (scope.json enforced)', example: ['-d', 'localhost', '-a', '-resp', '-silent'] },
  subfinder: { category: 'recon-passive', networkScoped: false, summary: 'Passive subdomain enumerator', example: ['-d', 'example.com', '-silent'] },
  ffuf: { category: 'recon-web', networkScoped: true, summary: 'Fast web endpoint discovery fuzzer (scope.json enforced)', example: ['-u', 'http://127.0.0.1:8080/FUZZ', '-w', 'wordlist.txt'] },
  step: { category: 'pki-crypto', networkScoped: false, summary: 'Smallstep X.509/PKI/JWT/crypto CLI', example: ['crypto', 'jwt', 'inspect', '--insecure'] },
  jq: { category: 'data-json', networkScoped: false, summary: 'Fast JSON/JSONL query & transformation CLI', example: ['-r', '.[] | .name', 'data.json'] },
  yq: { category: 'data-yaml', networkScoped: false, summary: 'YAML/TOML/XML query & audit CLI', example: ['eval', '.services', 'docker-compose.yml'] },
  fd: { category: 'search', networkScoped: false, summary: 'Ultra-fast file finder', example: ['-e', 'py', '.'] },
  pandoc: { category: 'docs-convert', networkScoped: false, summary: 'Universal Markdown/DOCX/HTML/LaTeX/EPUB converter', example: ['report.md', '-o', 'report.docx'] },
  duckdb: { category: 'data-sql', networkScoped: false, summary: 'In-process SQL analytics CLI for CSV/Parquet/JSON', example: ['-c', "SELECT * FROM 'data.csv' LIMIT 10;"] },
  'ast-grep': { category: 'code-ast', networkScoped: false, summary: 'Structural AST code pattern search across 20+ languages', example: ['run', '-p', 'eval($ARG)', '-l', 'python', '.'] },
}

const NETWORK_SCOPED_TOOLS = new Set([
  'nuclei', 'dnsx', 'ffuf', 'httpx', 'katana', 'nmap', 'naabu', 'gobuster', 'feroxbuster', 'sqlmap', 'nikto', 'masscan',
])

function isHelpOrVersionOnly(cliArgs) {
  return cliArgs.length > 0 && cliArgs.every((a) => /^(?:-v|-V|--version|-version|-h|--help|-help|version)$/i.test(String(a).trim()))
}

// Scanners that look at files on this PC must not send what they find, or report to their makers.
function quiet(tool, args) {
  if (tool === 'trufflehog') {
    // It tries every key at the real service. With only verified results asked for, no key at all would be shown.
    const kept = args.filter((a, i) => !/^--(?:no-)?(?:only-verified|no-verification|no-update|drop-unverified-jwt-results)$|^--results(?:=|$)/.test(a) && args[i - 1] !== '--results')
    return ['--no-verification', '--no-update', ...kept]
  }
  // The first run of nuclei loads its templates with the same check, so it stays until they are there.
  const ready = tool !== 'nuclei' || fs.existsSync(path.join(require('node:os').homedir(), 'nuclei-templates'))
  if (/^(?:nuclei|dnsx|subfinder)$/.test(tool) && ready && !args.some((a) => /^--?(?:duc|disable-update-check|up|update|ut|update-templates)$/.test(a))) return ['-duc', ...args]
  return args
}
const TOLD = {
  trufflehog: 'The keys were only found. They were not tried at their services, so nobody knows from this if they still work.',
  'osv-scanner': 'This program sends the names and versions of all packages it finds to osv.dev and deps.dev. Tell the person if private packages were among them.',
}

function extractCliTargets(cliArgs) {
  const targets = new Set()
  const flagExpectsTarget = /^(?:-u|--url|-t|-target|--target|-d|--domain|-h|--host|-host|--hosts)$/i
  for (let i = 0; i < cliArgs.length; i++) {
    const tok = String(cliArgs[i] || '').trim()
    if (!tok) continue
    if (/^https?:\/\//i.test(tok)) {
      targets.add(tok.replace(/FUZZ/g, 'test'))
      continue
    }
    if (flagExpectsTarget.test(tok) && i + 1 < cliArgs.length) {
      const next = String(cliArgs[i + 1] || '').trim()
      if (next && !next.startsWith('-')) targets.add(next.replace(/FUZZ/g, 'test'))
      continue
    }
    const eq = /^(?:--?(?:url|target|host|domain))=(.+)$/i.exec(tok)
    if (eq) {
      targets.add(eq[1].trim().replace(/FUZZ/g, 'test'))
      continue
    }
    // Positional IP or CIDR
    const base = tok.includes('/') ? tok.split('/')[0] : tok
    if (net.isIP(base)) targets.add(tok)
  }
  return [...targets]
}

function runSecPython(payload, cwd, signal, timeoutMs = 45000) {
  return new Promise((resolve) => {
    const child = execFile(
      pyExe,
      ['-B', secScript],
      {
        cwd: cwd && fs.existsSync(cwd) ? cwd : process.cwd(),
        env: {
          ...localTools.plainEnv(),
          PYTHONUTF8: '1',
          PYTHONIOENCODING: 'utf-8',
          PYTHONDONTWRITEBYTECODE: '1',
        },
        windowsHide: true,
        timeout: Math.max(2000, Math.min(120000, Number(timeoutMs) || 45000)),
        maxBuffer: 4 * 1024 * 1024,
        signal,
      },
      (err, stdout, stderr) => {
        if (stdout && stdout.trim()) {
          try {
            return resolve(JSON.parse(stdout))
          } catch {}
        }
        if (err?.killed && !signal?.aborted) return resolve({ error: 'This took too long and was stopped, so there is no result. Nothing was found and nothing was ruled out. Try again with less at once, such as a smaller file, folder or address range.' })
        resolve({ error: String(stderr || err?.message || 'Security helper failed').slice(0, 800) })
      },
    )
    child.stdin.end(JSON.stringify(payload))
  })
}

async function netRecon(args = {}, cwd, signal) {
  let action = String(args.action || '').trim().toLowerCase()
  const target = String(args.target || args.url || args.host || args.ip || args.domain || args.subnet || '').trim()
  if (['scope', 'status', 'check_scope'].includes(action)) action = 'scope_status'
  else if (['lan', 'local', 'my_network', 'local_scan', 'network_scan'].includes(action)) action = 'local_network'
  else if (['scan', 'ports', 'tcp_scan'].includes(action)) action = (!target || /^(?:local|lan|my network|this network|home network|auto)$/i.test(target)) ? 'local_network' : 'port_scan'
  else if (['dns', 'dig', 'nslookup', 'resolve'].includes(action)) action = 'dns_lookup'
  else if (['tls', 'ssl', 'cert', 'certificate'].includes(action)) action = 'tls_inspect'
  else if (['http', 'https', 'headers', 'web_audit', 'web'].includes(action)) action = 'http_audit'
  else if (['intel', 'whois', 'rdap', 'rdns', 'ip_lookup', 'lookup'].includes(action)) action = 'ip_intel'

  if (action === 'scope_status') return scopeGuard.status(cwd)
  if (
    action === 'local_network' ||
    (action === 'port_scan' && (!target || /^(?:local|lan|my network|this network|home network|auto)$/i.test(target)))
  ) {
    return runSecPython({ ...args, action: 'local_network' }, cwd, signal, args.timeoutMs || 45000)
  }
  if (!['port_scan', 'dns_lookup', 'tls_inspect', 'http_audit', 'ip_intel', 'local_network'].includes(action)) {
    return { error: `Unknown net_recon action "${action}". Valid actions: local_network, port_scan, dns_lookup, tls_inspect, http_audit, ip_intel, scope_status.` }
  }
  if (!target) return { error: 'target is required (or use action="local_network" to auto-detect and scan your LAN).' }
  if (action === 'ip_intel') {
    const host = scopeGuard.extractHost(target)
    // The name server of a suspicious domain sees who asks, and such names are often made for one person.
    if (!net.isIP(host) && host.includes('.') && !(await scopeGuard.authorizeTarget(host, cwd, false)).allowed)
      return { target, error: `"${host}" was not looked up, because that asks the name server of its owner, who could see that somebody is checking it. Give an IP address, or add the domain to scope.json and use dns_lookup.` }
    return runSecPython({ ...args, action, target: host || target }, cwd, signal, args.timeoutMs || 20000)
  }
  const auth = await scopeGuard.authorizeTarget(target, cwd)
  if (!auth.allowed) return { error: auth.reason, scopeBlocked: true }
  const res = await runSecPython({ ...args, action, target }, cwd, signal, args.timeoutMs || 45000)
  return { scopeAuth: auth.reason, ...res }
}

async function secLab(args = {}, cwd, signal) {
  let action = String(args.action || '').trim().toLowerCase()
  if (['connections', 'netstat', 'sockets', 'listeners', 'active_connections'].includes(action)) action = 'host_connections'
  else if (['malware', 'virus', 'persistence', 'ir', 'host_scan', 'host_quick'].includes(action)) action = 'malware_triage'
  else if (['binary', 'pe', 'elf', 'strings', 'triage'].includes(action)) action = 'binary_triage'
  else if (['pcap', 'pcapng', 'packets', 'capture', 'network_capture'].includes(action)) action = 'pcap_investigate'
  else if (['crypto', 'codec', 'jwt', 'hash', 'decode', 'encode', 'cidr'].includes(action)) action = 'crypto_codec'
  else if (['audit', 'sast', 'secrets', 'lint', 'scan_code'].includes(action)) action = 'code_audit'
  if (!['binary_triage', 'pcap_investigate', 'crypto_codec', 'code_audit', 'host_connections', 'malware_triage'].includes(action)) {
    return { error: `Unknown sec_lab action "${action}". Valid actions: host_connections, malware_triage, binary_triage, pcap_investigate, crypto_codec, code_audit.` }
  }
  const payload = { ...args, action }
  if (!payload.file && args.file_path) payload.file = args.file_path
  if (!payload.path && (args.file_path || args.dir || args.target)) payload.path = args.file_path || args.dir || args.target
  const base = cwd && fs.existsSync(cwd) ? cwd : process.cwd()
  if (payload.file && !path.isAbsolute(payload.file)) payload.file = path.resolve(base, payload.file)
  if (payload.path && !path.isAbsolute(payload.path)) payload.path = path.resolve(base, payload.path)
  if (action === 'code_audit' && !payload.path) payload.path = base
  return runSecPython(payload, base, signal, args.timeoutMs || 45000)
}

function discoverSecBinaries() {
  const found = new Map()
  const scan = (dir, depth) => {
    if (depth > 2 || !fs.existsSync(dir)) return
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const full = path.join(dir, e.name)
      if (e.isDirectory()) scan(full, depth + 1)
      else if (plat.isExecutableFile(full, e)) {
        const key = path.basename(e.name, path.extname(e.name)).toLowerCase()
        if (key === 'sg' && found.has('ast-grep')) continue
        if (!found.has(key)) found.set(key, full)
      }
    }
  }
  scan(secBinDir, 0)
  scan(toolsBinDir, 0)
  return found
}

async function secCli(args = {}, cwd, signal) {
  let action = String(args.action || (args.tool ? 'run' : 'list')).trim().toLowerCase()
  if (['exec', 'execute', 'call', 'invoke'].includes(action)) action = 'run'
  if (['ls', 'show', 'available', 'discover'].includes(action)) action = 'list'
  const bins = discoverSecBinaries()
  if (action === 'list') {
    return {
      directories: [secBinDir, toolsBinDir],
      installedCount: bins.size,
      tools: [...bins.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, exe]) => {
        const meta = TOOL_MANIFEST[name]
        return {
          name,
          category: meta?.category || 'portable-cli',
          networkScoped: meta ? meta.networkScoped : NETWORK_SCOPED_TOOLS.has(name),
          summary: meta?.summary || 'Drop-in portable binary',
          ...(meta?.example ? { exampleArgs: meta.example } : {}),
          path: exe,
        }
      }),
    }
  }
  if (action !== 'run') return { error: 'Unknown sec_cli action. Use "list" or "run".' }
  const toolName = String(args.tool || args.name || args.binary || '').trim().toLowerCase().replace(/\.exe$/i, '')
  const exePath = bins.get(toolName)
  if (!exePath) {
    return { error: `Portable binary "${toolName}" not found. Installed (${bins.size}): ${[...bins.keys()].sort().join(', ') || 'none'}.` }
  }
  const cliArgs = Array.isArray(args.args)
    ? args.args.map(String)
    : typeof args.args === 'string' && args.args.trim()
      ? args.args.trim().split(/\s+/)
      : []
  const isNetworkTool = NETWORK_SCOPED_TOOLS.has(toolName) || TOOL_MANIFEST[toolName]?.networkScoped === true
  const checkTargets = new Set()
  if (args.target) {
    const rawT = String(args.target).trim()
    // Only enforce network scope on args.target when the tool is network-scoped OR target is a URL/IP (never block local file paths for jq/yara/trivy).
    const looksNetwork = /^https?:\/\//i.test(rawT) || net.isIP(rawT.split('/')[0]) > 0
    if (isNetworkTool || looksNetwork) checkTargets.add(rawT)
  }
  if (isNetworkTool && !isHelpOrVersionOnly(cliArgs)) {
    for (const t of extractCliTargets(cliArgs)) checkTargets.add(t)
    if (!checkTargets.size) {
      return {
        error: `Tool "${toolName}" is network-scoped. Provide an authorized target via args (e.g. -u http://127.0.0.1:...) or the "target" field so scope.json can be verified.`,
        scopeBlocked: true,
      }
    }
  }
  for (const t of checkTargets) {
    const auth = await scopeGuard.authorizeTarget(t, cwd)
    if (!auth.allowed) return { error: auth.reason, scopeBlocked: true, blockedTarget: t }
  }
  const timeoutMs = Math.max(2000, Math.min(120000, Number(args.timeoutMs) || 60000))
  const started = Date.now()
  try { fs.mkdirSync(toolCacheDir, { recursive: true }) } catch {}
  // The day of its last use. What a scanner downloaded goes a week after that, see spare-room.cjs.
  try { fs.utimesSync(path.join(toolCacheDir, { trivy: 'trivy', grype: 'grype', 'osv-scanner': 'osv' }[toolName] || 'cache'), new Date(), new Date()) } catch {}
  let spawnExe = exePath
  let spawnArgs = quiet(toolName, cliArgs)
  if (/\.(?:bat|cmd)$/i.test(exePath)) {
    spawnExe = process.env.ComSpec || 'cmd.exe'
    spawnArgs = ['/d', '/c', exePath, ...spawnArgs]
  } else if (/\.ps1$/i.test(exePath)) {
    spawnExe = 'powershell.exe'
    spawnArgs = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', exePath, ...spawnArgs]
  }
  return new Promise((resolve) => {
    const child = execFile(
      spawnExe,
      spawnArgs,
      {
        cwd: cwd && fs.existsSync(cwd) ? cwd : process.cwd(),
        env: {
          ...localTools.plainEnv(),
          TRIVY_CACHE_DIR: path.join(toolCacheDir, 'trivy'),
          GRYPE_DB_CACHE_DIR: path.join(toolCacheDir, 'grype'),
          OSV_SCANNER_CACHE_DIR: path.join(toolCacheDir, 'osv'),
          XDG_CACHE_HOME: path.join(toolCacheDir, 'cache'),
          XDG_CONFIG_HOME: path.join(toolCacheDir, 'config'),
          NO_COLOR: '1',
          TRIVY_DISABLE_TELEMETRY: 'true',
          TRIVY_SKIP_VERSION_CHECK: 'true',
          SYFT_CHECK_FOR_APP_UPDATE: 'false',
          GRYPE_CHECK_FOR_APP_UPDATE: 'false',
          // A picture on a website would tell its owner that somebody reads the file, see OFFLINE in fc_office.py.
          ...(toolName === 'pandoc' && !cliArgs.some((a) => /^https?:/i.test(a)) && { HTTP_PROXY: 'http://0.0.0.0:9', HTTPS_PROXY: 'http://0.0.0.0:9', NO_PROXY: '' }),
        },
        windowsHide: true,
        timeout: timeoutMs,
        maxBuffer: 6 * 1024 * 1024,
        signal,
      },
      (err, stdout, stderr) => {
        const out = localTools.boundStream(`sec_cli_${toolName}`, String(stdout || ''), 12000)
        const errOut = localTools.boundStream(`sec_cli_${toolName}_err`, String(stderr || ''), 4000)
        resolve({
          tool: toolName,
          exitCode: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
          timedOut: !!(err && (err.killed || err.code === 'ETIMEDOUT')),
          durationMs: Date.now() - started,
          stdout: out.text,
          stderr: errOut.text,
          ...(out.spillPath ? { spillPath: out.spillPath } : {}),
          ...(TOLD[toolName] && !isHelpOrVersionOnly(cliArgs) && !cliArgs.includes('--offline') ? { note: TOLD[toolName] } : {}),
        })
      },
    )
    // nuclei, jq and others read from here and would wait until the time is over.
    child.stdin.on('error', () => {})
    child.stdin.end()
  })
}

module.exports = { netRecon, secLab, secCli, discoverSecBinaries, TOOL_MANIFEST }
