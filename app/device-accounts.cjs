'use strict'
const { execFile } = require('node:child_process')
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
function powershell(script, input = '') {
  return new Promise((resolve, reject) => {
    const bad = () => reject(Error('Windows could not open the account store for this user.'))
    const c = execFile(
      path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference='Stop';" + script],
      { windowsHide: true, timeout: 20000, maxBuffer: 12 * 1024 ** 2 },
      (e, out) => (e ? bad() : resolve(out.trim())),
    )
    c.stdin.on('error', bad)
    c.stdin.end(input)
  })
}
const identityScript =
  "[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value;[Microsoft.Win32.Registry]::GetValue('HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography','MachineGuid','')"
const dpapi = async (operation, bytes) => {
  const command =
    'Add-Type -AssemblyName System.Security;$data=[Convert]::FromBase64String([Console]::In.ReadToEnd());[Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::' +
    operation +
    '($data,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser))'
  const value = await powershell(command, bytes.toString('base64'))
  if (!value) throw Error('Could not protect local accounts.')
  return Buffer.from(value, 'base64')
}
async function device(home, identity) {
  let id,
    temporary = false
  try {
    const value = identity || (await powershell(identityScript))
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
module.exports = { device, storage }
