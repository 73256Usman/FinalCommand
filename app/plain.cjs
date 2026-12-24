'use strict'
// Windows and Node name a fault with a code and an English half sentence for programmers. A person reads what
// happened and what to do. Texts that were written for people stay as they are.
const path = require('node:path')
const FULL = /\bENOSPC\b|no space left|not enough space on the disk|disk (?:is )?full/i
const drive = (e) => path.parse(String(e?.path || e?.dest || '')).root.slice(0, 2) || path.parse(__dirname).root.slice(0, 2)
function plain(e) {
  const text = String(e?.message || e).replace(/^(?:Uncaught )?(?:\w*Error: )+/, ''), code = e?.code || /^(E[A-Z]{3,}|SQLITE_\w+)\b/.exec(text)?.[1] || ''
  if (code === 'ENOSPC' || code === 'SQLITE_FULL' || FULL.test(text)) return `Drive ${drive(e)} is full, so nothing can be saved. Delete or move some files to free up space, then try again.`
  const away = /\b(?:ENOTFOUND|EAI_AGAIN|ENETUNREACH)\b(?: ([a-z\d.-]*[a-z][a-z\d.-]*))?/i.exec(text)
  if (away) return `${away[1] || 'The website'} could not be reached. Check the internet connection and the address, then try again.`
  const root = path.join(__dirname, '..').toLowerCase()
  if (/^(?:EACCES|EPERM|EROFS)$/.test(code) && e?.path && !String(e.path).toLowerCase().startsWith(root)) return `Windows does not allow access to ${path.basename(String(e.path))}. It may be open in another program or protected.`
  if (/^(?:EACCES|EPERM|EROFS)$/.test(code)) return 'Windows does not let FinalCommand write to its folder. Allow it in your antivirus program, then try again.'
  if (code === 'EBUSY' || code === 'SQLITE_BUSY') return 'Another program is using a file of FinalCommand. Close it or restart the PC, then try again.'
  if (code === 'MODULE_NOT_FOUND' || code === 'ERR_MODULE_NOT_FOUND' || /^cannot find module/i.test(text)) return 'A part of FinalCommand is missing. Run the setup again to bring it back. Your chats, projects and models stay as they are.'
  if (code === 'EMFILE' || code === 'ENOMEM') return 'The PC is out of memory right now. Close a few programs, then try again.'
  if (code === 'EIO' || code === 'ENXIO' || code === 'ENODEV') return `Drive ${drive(e)} does not answer. Plug it in again, then try again.`
  return text
}
module.exports = { plain }
