'use strict'
// Authorized target scoping for active network/HTTP recon tools.
// Default policy: always permits localhost & private RFC1918 lab ranges,
// plus any host, CIDR, or domain explicitly listed in project scope.json
// or <FinalCommand>/data/scope.json.
const fs = require('node:fs'),
  path = require('node:path'),
  net = require('node:net'),
  dns = require('node:dns').promises

const root = path.resolve(__dirname, '..')

const PRIVATE_V4 = new net.BlockList()
PRIVATE_V4.addSubnet('127.0.0.0', 8, 'ipv4')
PRIVATE_V4.addSubnet('10.0.0.0', 8, 'ipv4')
PRIVATE_V4.addSubnet('172.16.0.0', 12, 'ipv4')
PRIVATE_V4.addSubnet('192.168.0.0', 16, 'ipv4')
PRIVATE_V4.addSubnet('169.254.0.0', 16, 'ipv4')
PRIVATE_V4.addSubnet('100.64.0.0', 10, 'ipv4') // CGNAT / lab VPNs (Tailscale etc.)

const PRIVATE_V6 = new net.BlockList()
PRIVATE_V6.addAddress('::1', 'ipv6')
PRIVATE_V6.addSubnet('fc00::', 7, 'ipv6')
PRIVATE_V6.addSubnet('fe80::', 10, 'ipv6')

function readScopeFile(file) {
  try {
    if (!fs.existsSync(file)) return null
    const raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    if (!raw || typeof raw !== 'object') return null
    const rawHosts = raw.hosts || raw.allowed_hosts
    const rawCidrs = raw.cidrs || raw.allowed_cidrs
    const rawDomains = raw.domains || raw.allowed_domains
    return {
      file,
      engagement: String(raw.engagement || path.basename(path.dirname(file))),
      hosts: Array.isArray(rawHosts) ? rawHosts.map((x) => String(x).trim().toLowerCase()).filter(Boolean) : [],
      cidrs: Array.isArray(rawCidrs) ? rawCidrs.map((x) => String(x).trim()).filter(Boolean) : [],
      domains: Array.isArray(rawDomains) ? rawDomains.map((x) => String(x).trim().toLowerCase()).filter(Boolean) : [],
      exclude: Array.isArray(raw.exclude) ? raw.exclude.map((x) => String(x).trim().toLowerCase()).filter(Boolean) : [],
      allowPrivateLabs: raw.allowPrivateLabs !== false,
    }
  } catch {
    return null
  }
}

function loadScope(cwd) {
  const candidates = []
  if (cwd) candidates.push(path.join(cwd, 'scope.json'))
  candidates.push(path.join(root, 'data', 'scope.json'))
  const merged = {
    files: [],
    engagement: cwd ? path.basename(cwd) : 'Local Lab',
    hosts: new Set(),
    cidrs: [],
    domains: new Set(),
    exclude: new Set(),
    allowPrivateLabs: true,
  }
  for (const f of candidates) {
    const s = readScopeFile(f)
    if (!s) continue
    merged.files.push(f)
    if (s.engagement) merged.engagement = s.engagement
    if (s.allowPrivateLabs === false) merged.allowPrivateLabs = false
    for (const h of s.hosts) merged.hosts.add(h)
    for (const c of s.cidrs) merged.cidrs.push(c)
    for (const d of s.domains) merged.domains.add(d)
    for (const e of s.exclude) merged.exclude.add(e)
  }
  return merged
}

function buildBlockList(cidrs) {
  const bl = new net.BlockList()
  for (const entry of cidrs) {
    const [ip, prefixStr] = String(entry).split('/')
    const fam = net.isIP(ip)
    if (!fam) continue
    const prefix = prefixStr !== undefined ? Number(prefixStr) : fam === 4 ? 32 : 128
    if (!Number.isInteger(prefix)) continue
    try {
      bl.addSubnet(ip, prefix, fam === 4 ? 'ipv4' : 'ipv6')
    } catch {}
  }
  return bl
}

function isPrivateIp(ip) {
  const fam = net.isIP(ip)
  if (fam === 4) return PRIVATE_V4.check(ip, 'ipv4')
  if (fam === 6) return PRIVATE_V6.check(ip, 'ipv6')
  return false
}

function matchesDomain(host, domains) {
  const h = host.toLowerCase().replace(/\.$/, '')
  for (const d of domains) {
    const clean = d.replace(/^\*\./, '').replace(/\.$/, '')
    if (!clean) continue
    if (h === clean || h.endsWith('.' + clean)) return true
  }
  return false
}

function extractHost(target) {
  const raw = String(target || '').trim()
  if (!raw) return ''
  if (/^https?:\/\//i.test(raw)) {
    try {
      return new URL(raw).hostname
    } catch {
      return ''
    }
  }
  // CIDR target
  if (raw.includes('/')) return raw.split('/')[0]
  // host:port (non-IPv6)
  if (raw.includes(':') && !raw.startsWith('[') && raw.indexOf(':') === raw.lastIndexOf(':'))
    return raw.split(':')[0]
  return raw.replace(/^\[|\]$/g, '')
}

async function authorizeTarget(target, cwd, resolve = true) {
  const raw = String(target || '').trim()
  const host = extractHost(raw).toLowerCase()
  if (!host) return { allowed: false, reason: 'Empty or invalid target.' }
  const scope = loadScope(cwd)
  if (scope.exclude.has(host) || scope.exclude.has(raw.toLowerCase())) {
    return { allowed: false, reason: `Target "${raw}" is explicitly excluded in scope.json.` }
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.lab')) {
    if (scope.allowPrivateLabs) return { allowed: true, reason: 'local/lab hostname', host }
  }
  const customBlocks = buildBlockList(scope.cidrs)
  const ipFam = net.isIP(host)
  if (ipFam) {
    // If CIDR was passed (not an http(s) URL), validate prefix size (prevent accidental /8 internet scans)
    if (!/^https?:\/\//i.test(raw) && raw.includes('/')) {
      const prefix = Number(raw.split('/')[1])
      if (ipFam === 4 && (!Number.isInteger(prefix) || prefix < 20 || prefix > 32)) {
        return { allowed: false, reason: `CIDR "${raw}" is too broad (max /20 per scan call).` }
      }
    }
    if (scope.allowPrivateLabs && isPrivateIp(host)) {
      return { allowed: true, reason: 'private RFC1918/loopback lab IP', host }
    }
    if (scope.hosts.has(host) || customBlocks.check(host, ipFam === 4 ? 'ipv4' : 'ipv6')) {
      return { allowed: true, reason: 'authorized in scope.json', host }
    }
    return {
      allowed: false,
      reason: `Target "${raw}" is a public IP not listed in scope.json. Add it to "${path.join(cwd || root, 'scope.json')}" (under "hosts" or "cidrs") to authorize active scanning.`,
    }
  }
  // Hostname/domain
  if (scope.hosts.has(host) || matchesDomain(host, scope.domains)) {
    return { allowed: true, reason: 'authorized domain/host in scope.json', host }
  }
  // Resolve hostname to see if it points to a private/loopback lab IP
  if (scope.allowPrivateLabs && resolve) {
    try {
      const addrs = await dns.lookup(host, { all: true })
      if (addrs.length && addrs.every((a) => isPrivateIp(a.address))) {
        return { allowed: true, reason: 'resolves exclusively to private lab IP', host, addresses: addrs.map((a) => a.address) }
      }
    } catch {}
  }
  return {
    allowed: false,
    reason: `Target "${raw}" is not in authorized scope. Localhost & private RFC1918 labs are allowed automatically; for other authorized targets, create or update scope.json (e.g. {"domains":["target.example"],"hosts":["203.0.113.10"],"cidrs":["203.0.113.0/24"]}).`,
  }
}

function status(cwd) {
  const s = loadScope(cwd)
  return {
    engagement: s.engagement,
    scopeFiles: s.files,
    allowPrivateLabs: s.allowPrivateLabs,
    defaultAllowed: s.allowPrivateLabs ? ['localhost', '127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10', '::1', 'fc00::/7'] : [],
    authorizedHosts: [...s.hosts],
    authorizedCidrs: s.cidrs,
    authorizedDomains: [...s.domains],
    excluded: [...s.exclude],
  }
}

module.exports = { authorizeTarget, loadScope, status, isPrivateIp, extractHost }
