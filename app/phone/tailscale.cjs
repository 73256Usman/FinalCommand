'use strict'
// Asks Tailscale, the program that joins the devices of one person to a private network, and lets it lead the phone to
// the door. The app brings nothing of it along and changes none of its settings. The way exists only while this app
// runs: Tailscale closes it as soon as the program that opened it ends, however it ends.
const { execFile, spawn } = require('node:child_process')
const fs = require('node:fs'), path = require('node:path'), https = require('node:https')
// The public variant of Tailscale only knows the places 443, 8443 and 10000, so a page at this one can never be public.
const PORT = 7443
const program = () => [process.env.ProgramFiles, process.env.ProgramW6432].filter(Boolean).map((d) => path.join(d, 'Tailscale', 'tailscale.exe')).find((f) => fs.existsSync(f)) || ''
function ask(...args) {
  return new Promise((ok, no) => {
    const file = program()
    if (!file) return no(Object.assign(Error('Tailscale is not installed on this PC.'), { missing: true }))
    execFile(file, args, { windowsHide: true, timeout: 15000, maxBuffer: 32 * 1024 * 1024 }, (e, out) => {
      try { ok(JSON.parse(out)) } catch { no(e || Error('Tailscale gave no answer.')) }
    })
  })
}
const bare = (name) => String(name || '').replace(/\.$/, '').toLowerCase()
const STEPS = { Running: 'ready', Starting: 'starting', NoState: 'starting', Stopped: 'off', NeedsLogin: 'out', NeedsMachineAuth: 'waiting' }
/** How this PC stands in the private network, out of the long answer of Tailscale. */
function facts(s) {
  const self = s?.Self || {}, login = String(s?.User?.[self.UserID]?.LoginName || ''), name = bare(self.DNSName)
  let step = STEPS[s?.BackendState] || 'starting'
  if (step === 'ready') {
    // A PC with a tag belongs to a company and not to a person. Nobody could be told apart there.
    if (self.Tags?.length) step = 'tagged'
    // Another alphabet arrives at the door in another spelling, so it would never fit.
    else if (!/^[\x21-\x7e]{1,200}$/.test(login)) step = 'login'
    else if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(name)) step = 'name'
  }
  const phones = Object.values(s?.Peer || {}).filter((p) => p?.OS === 'iOS' && p.UserID === self.UserID)
  return {
    step, name, login, addresses: (self.TailscaleIPs || []).map(String),
    sealed: (s?.CertDomains || []).map(bare).includes(name),
    // Tailscale signs a device out after a while, unless that is switched off for it.
    ends: self.KeyExpiry || '',
    phones: phones.map((p) => ({ name: bare(p.DNSName).split('.')[0] || String(p.HostName || ''), online: !!p.Online })),
  }
}
async function look() {
  try { return facts(await ask('status', '--json')) } catch (e) { return { ...facts(null), step: e.missing ? 'missing' : 'closed' } }
}
/** Which device has this address right now, and whose it is. */
async function who(address) {
  const { Node: n, UserProfile: user } = await ask('whois', '--json', address), addresses = (n?.Addresses || []).map((a) => String(a).split('/')[0])
  if (!n?.StableID || !addresses.includes(address)) throw Error('Tailscale does not know this device.')
  return { node: String(n.StableID), name: String(n.ComputedName || bare(n.Name).split('.')[0] || 'Phone'), addresses, login: String(user?.LoginName || ''), tagged: !!n.Tags?.length }
}
/** Whether new devices need a signature of one that is known already. */
const locked = async () => !!(await ask('lock', 'status', '--json')).Enabled
const find = (x, name, fits) => !!x && typeof x === 'object' && Object.entries(x).some(([k, v]) => (k === name ? Object.entries(v || {}).some(fits) : find(v, name, fits)))
/** What Tailscale really does at this place: whether it leads here, and whether the whole internet could come along. */
const serving = (config) => ({ here: find(config, 'TCP', ([at]) => at === String(PORT)), open: find(config, 'AllowFunnel', ([at, on]) => !!on && at.endsWith(':' + PORT)) })
const served = async () => serving(await ask('serve', 'status', '--json'))
/** Opens the page the way a phone does. The first time, this also gets the certificate, which can take a minute. */
function reach(owner, address, body) {
  return new Promise((done) => {
    const req = https.get({ host: address, port: PORT, servername: owner.name, path: '/', headers: { host: owner.name + ':' + PORT }, agent: false, timeout: 70000 }, (res) => {
      const parts = []
      res.on('data', (d) => parts.push(d)).on('end', () => done(res.statusCode === 200 && Buffer.concat(parts).equals(body))).on('error', () => done(false))
    })
    req.on('timeout', () => req.destroy()).on('error', () => done(false))
  })
}
/** The way to the door, for as long as it is wanted. `tell` hears when it changes. */
class Way {
  constructor(tell = () => {}) {
    Object.assign(this, { tell, state: '', link: '', child: null })
  }
  set(state, link = '') {
    if (state === this.state && link === this.link) return
    Object.assign(this, { state, link })
    this.tell(state)
  }
  open(port) {
    this.close()
    let said = ''
    const child = (this.child = spawn(program(), ['serve', '--https=' + PORT, 'http://127.0.0.1:' + port], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }))
    this.set('starting')
    const read = (d) => {
      if (this.child !== child || said.length > 20000) return
      said += d
      if (/^Available on the internet/m.test(said)) return this.over('public')
      if (/^Available within your tailnet/m.test(said)) return this.set('open')
      // Tailscale wants one yes on its own website first. It goes on by itself after that.
      const link = /https:\/\/login\.tailscale\.com\/[\w\-./?=&%]+/.exec(said)?.[0]
      if (link) this.set('https', link)
    }
    child.stdout.on('data', read)
    child.stderr.on('data', read)
    // Sometimes it only names its website and ends. The link stays on the page then, until the next try.
    const gone = () => { if (this.child === child) this.over(/already (?:exists|serving)/i.test(said) ? 'taken' : this.link ? 'https' : 'ended', this.link) }
    child.on('error', gone).on('close', gone)
  }
  over(state, link) {
    const child = this.child
    this.child = null
    child?.kill()
    this.set(state, link)
  }
  close() {
    if (this.child || this.state) this.over('')
  }
}
module.exports = { PORT, program, look, facts, who, locked, serving, served, reach, Way }
