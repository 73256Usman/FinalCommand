'use strict'
// "My documents" must mean the person's own Documents folder in every tool, however the model writes it.
const fs = require('node:fs')
const path = require('node:path')
const FIELDS = ['file_path', 'path', 'file', 'directory', 'folder', 'workdir', 'cwd', 'output', 'output_path', 'destination', 'target']
const HOME = /^(?:~|%USERPROFILE%|\$HOME|\$\{?env:USERPROFILE\}?)(?=[\\/]|$)/i

// The real path for a value such as "~/Downloads/a.txt" or a shortened "\user\Documents".
// A path that exists is never changed, and neither is a relative one, which belongs to the project.
function real(value, places, exists = fs.existsSync) {
  const home = places.Home
  if (HOME.test(value)) {
    const rest = value.replace(HOME, '').replace(/^[\\/]+/, '')
    const [first, ...more] = rest.split(/[\\/]+/)
    const known = Object.keys(places).find((k) => k !== 'drives' && k.toLowerCase() === first.toLowerCase())
    return known ? path.join(places[known], ...more) : home ? path.join(home, rest) : value
  }
  if (!/^(?:[a-z]:)?[\\/]/i.test(value) || exists(value)) return value
  const parts = value.split(/[\\/]+/)
  for (let i = parts.length - 1; i > 0; i--) {
    const known = Object.keys(places).find((k) => k !== 'drives' && k !== 'Home' && k.toLowerCase() === parts[i].toLowerCase())
    if (!known) continue
    const made = path.join(places[known], ...parts.slice(i + 1))
    // Only when that leads somewhere: the file itself, or the folder a new file goes into.
    return exists(made) || exists(path.dirname(made)) ? made : value
  }
  return value
}
function fix(args, places, exists) {
  if (!places || !args || typeof args !== 'object') return args
  let out = args
  for (const k of FIELDS)
    if (typeof args[k] === 'string' && args[k]) {
      const to = real(args[k], places, exists)
      if (to !== args[k]) out = { ...out, [k]: to }
    }
  return out
}
const SAYS = /\b(?:desktop|documents?|downloads?|pictures?|photos?|folders?|files?|home|drives?|disk|usb|ssd|pc|computer|laptop|save|install|get|unpack|unzip|zip)\b/i
const OWN = /\b(?:desktop|my (?:documents?|downloads?|pictures?|photos?|home|pc|computer|laptop|drives?)|(?:documents?|downloads?|pictures?) folder|(?:in|from|to|into|on|of) (?:my |the )?(?:documents|downloads|pictures|drive|disk|usb|ssd|pc|computer|laptop)|my [a-z]:? drive|[a-z]: ?drive|drive [a-z]|download(?:ed|ing)?|install)\b/i
const NOTE = '\n\nFolders on this computer. '
// The note stands right behind the words it explains, where a small model really uses it. It is
// the same every time, so what the model already read stays valid.
function note(messages, places) {
  if (!places) return
  for (const m of messages) {
    if (m.role !== 'user') continue
    const said = typeof m.content === 'string' ? m.content : (m.content || []).map((p) => p.text || '').join('\n')
    if (/^\s*</.test(said) || said.includes(NOTE) || !SAYS.test(said.slice(0, 4000)) || !OWN.test(said.slice(0, 4000))) continue
    if (typeof m.content === 'string') m.content += describe(places)
    else m.content.push({ type: 'text', text: describe(places) })
  }
}
// What attached files say is quoted in front of the request. It is data, and no word of it is a wish of the person. A line end in it is
// written as \n, so the first real line with these words ends the quote.
const QUOTE = /^(?:Earlier conversation [^\n]*\n)?(?:These newly uploaded files [^\n]*\n)?(?:Newly|Previously) attached files\. Read \d+ of \d+ as text\.[^]*?\nEnd of quoted data\.\n\s*(?:Current question: )?/
const quoted = (value) => QUOTE.exec(value)?.[0] || ''
// What the user wrote, without what the app put before and behind it. Every check that reads the request takes it from here.
const typed = (value) => value.slice(quoted(value).length).split(/\n\n(?:(?:Project location check|Folders on this computer)\. |<system-reminder>(?:This is a whole project|Trail through the records|The person said this aloud)\. )/)[0]
function describe(places) {
  const { drives = [], ...folders } = places
  return (
    NOTE + Object.entries(folders).map(([k, v]) => `${k} = ${v}`).join('; ') +
    (drives.length ? '. Drives: ' + drives.join(' ') : '') +
    '. Use these full paths when the request means one of them. The project folder is a different place.' +
    ' web_fetch only shows pages. To save a file from the web, use run_python or pwsh.'
  )
}
module.exports = { real, fix, describe, note, typed, quoted }
