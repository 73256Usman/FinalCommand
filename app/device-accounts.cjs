'use strict'
const { execFile } = require('node:child_process')
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
// One helper says who is signed in and protects or opens data for that person. It is Python and not
// PowerShell, because starting PowerShell froze the window for almost two seconds.
let helper = null
function askWindows(line) {
  if (!helper) {
    const waiting = []
    const root = path.join(__dirname, '..')
    const c = execFile(
      path.join(root, 'runtime', 'python', 'python.exe'),
      ['-I', '-S', path.join(root, 'app', 'windows_helper.py')],
      { windowsHide: true, maxBuffer: Infinity },
    )
    const me = (helper = { c, waiting })
    const fail = () => {
      if (helper === me) helper = null
      clearTimeout(me.quiet)
      for (const w of waiting.splice(0)) w.reject(Error('Windows could not open the account store for this user.'))
    }
    let text = ''
    c.stdout.on('data', (d) => {
      text += d
      for (let i; (i = text.indexOf('\n')) >= 0; text = text.slice(i + 1)) {
        const w = waiting.shift()
        const value = text.slice(0, i).trim()
        if (value === '!') w?.reject(Error('Windows could not open the account store for this user.'))
        else w?.resolve(value)
      }
    })
    c.on('error', fail)
    c.on('exit', fail)
    c.stdin.on('error', fail)
    me.stop = () => (fail(), c.kill())
    // A quiet helper must not keep a finished program open.
    me.hold = (on) => [c, c.stdin, c.stdout, c.stderr].forEach((x) => x[on ? 'ref' : 'unref']?.())
  }
  const { c, waiting, stop, hold } = helper
  hold(true)
  clearTimeout(helper.quiet)
  helper.quiet = setTimeout(() => waiting.length || stop(), 60000)
  helper.quiet.unref()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(stop, 20000)
    const end = (f) => (v) => (clearTimeout(timer), waiting.length || hold(false), f(v))
    waiting.push({ resolve: end(resolve), reject: end(reject) })
    c.stdin.write(line + '\n')
  })
}
// The chat server asks the desktop, which already has the helper running.
let count = 0
const asked = new Map()
function askDesktop(line) {
  if (!asked.size && !count)
    process.on('message', (m) => {
      if (m?.type !== 'fc-vault') return
      asked.get(m.id)?.(m.value)
      asked.delete(m.id)
    })
  const id = ++count
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => (asked.delete(id), reject(Error('The desktop did not answer.'))), 20000)
    asked.set(id, (value) => (clearTimeout(timer), value ? resolve(value) : reject(Error('Windows could not open the account store for this user.'))))
    process.send({ type: 'fc-vault', id, line }, (e) => e && asked.get(id)?.(''))
  })
}
async function answer(m, send) {
  let value = ''
  if (/^(?:Protect|Unprotect) [A-Za-z0-9+/=]*$/.test(m.line)) value = await askWindows(m.line).catch(() => '')
  send({ type: 'fc-vault', id: m.id, value })
}
const dpapi = async (operation, bytes) => {
  const ask = process.env.FC_VAULT && process.send ? askDesktop : askWindows
  const value = await ask(operation + ' ' + bytes.toString('base64'))
  if (!value) throw Error('Could not protect local accounts.')
  return Buffer.from(value, 'base64')
}
// The person does not change while the app runs, so a retry does not ask Windows again.
const devices = new Map()
function device(home, identity) {
  if (identity) return check(home, identity)
  if (!devices.has(home)) {
    const found = check(home)
    devices.set(home, found)
    void found.then((d) => d.temporary && devices.delete(home), () => devices.delete(home))
  }
  return devices.get(home)
}
async function check(home, identity) {
  let id,
    temporary = false
  try {
    // Keep the line endings. The name of the store is made from this exact text.
    const value = identity || Buffer.from(await askWindows('who'), 'base64').toString('utf8').trim()
    if (!/^S-[0-9-]+\s+[a-fA-F0-9-]{32,40}$/.test(value)) throw Error('Missing Windows profile')
    id = crypto
      .createHash('sha256')
      .update('finalcommand/user-v1/' + value)
      .digest('hex')
      .slice(0, 32)
    const test = Buffer.from('FinalCommand')
    if (!(await dpapi('Unprotect', await dpapi('Protect', test))).equals(test))
      throw Error('Windows account storage unavailable.')
  } catch {
    temporary = true
    id = crypto.randomBytes(16).toString('hex')
  }
  const folder = path.join(home, 'accounts')
  const filename = path.join(folder, id + (temporary ? '.session' : '.vault'))
  const first = !fs.existsSync(filename)
  return { id, filename, first, temporary }
}
// Managed connection records stay on the SSD, bound to the Windows user. The local
// server also uses this store for its loopback session, even without online accounts.
const cached = new Map()
function storage(read, write) {
  return {
    async readFile(file, encoding) {
      if (file.endsWith('.session')) {
        if (!cached.has(file)) throw Object.assign(Error('No session entries'), { code: 'ENOENT' })
        return cached.get(file).text
      }
      if (!file.endsWith('.vault')) return read(file, encoding)
      const sealed = await read(file)
      if (cached.get(file)?.sealed.equals(sealed)) return cached.get(file).text
      if (!sealed.subarray(0, 4).equals(Buffer.from('FCV1'))) throw Error('Invalid account store.')
      const text = (await dpapi('Unprotect', sealed.subarray(4))).toString('utf8')
      cached.set(file, { sealed, text })
      return text
    },
    async writeFileAtomic(file, text, options) {
      if (file.endsWith('.session')) {
        cached.set(file, { text })
        return
      }
      if (!file.endsWith('.vault')) return write(file, text, options)
      const sealed = Buffer.concat([Buffer.from('FCV1'), await dpapi('Protect', Buffer.from(text, 'utf8'))])
      await write(file, sealed, options)
      cached.set(file, { sealed, text })
    },
  }
}
const drives = async () => Buffer.from(await askWindows('drives'), 'base64').toString('utf8').split(' ').filter(Boolean)
module.exports = { device, storage, answer, drives }
