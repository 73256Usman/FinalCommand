'use strict'
// A page or a picture of the person, opened in the browser beside the chat. "file:///G:/x/todo.html", "G:\x\todo.html"
// and "todo.html" all mean the same file. It is shown through a small address of this PC, so the page works as on the web.
const fs = require('node:fs'), path = require('node:path')
const PAGE = /\.(?:html?|svg)$/i
const SHOWN = /\.(?:html?|svg|png|jpe?g|gif|webp|avif|ico|txt|md|json|xml|css|m?js|mp3|wav|ogg|mp4|webm|pdf|log|yaml|yml)$/i
const there = (f) => { try { return fs.statSync(f) } catch { return null } }
const inside = (file, top) => { const r = path.relative(top, file); return !r || (!/^\.\.(?:[\\/]|$)/.test(r) && !path.isAbsolute(r)) }

// Windows notes beside a file that it came from the internet. undefined: there is no note.
const marked = (file) => { try { return /ZoneId=[34]/.test(fs.readFileSync(file + ':Zone.Identifier', 'utf8')) } catch {} }
// Which file an address means. null: it is a web address or words, nothing on this PC.
function find(raw, folder) {
  let s = String(raw || '').trim().replace(/^["'`]+|["'`]+$/g, '')
  if (!s || /[\x00-\x1f]/.test(s)) return null
  const link = /^file:/i.test(s)
  if (link) s = s.replace(/^file:/i, '').replace(/^\/{0,3}(?=[a-z]:)/i, '').replace(/^\/{2,3}(?!\/)/, '')
  const full = /^[a-z]:[\\/]/i.test(s)
  // A folder of another computer is never asked for: Windows would hand it the sign-in of the person.
  if (/^\\\\/.test(s) || (link && /^\/\//.test(s))) return { error: 'Files of another computer do not open in the browser.' }
  if (!link && !full && /^[a-z][a-z\d+.-]*:/i.test(s)) return null
  if (!full && !folder) return link ? { error: 'Give the whole path of the file, such as C:\\Users\\Name\\page.html.' } : null
  const ways = [[s, '']], cut = /^([^?#]*)([?#].*)$/.exec(s)
  if (cut) ways.push([cut[1], cut[2]])
  for (const [f, rest] of [...ways]) if (/%[\da-f]{2}/i.test(f)) try { ways.push([decodeURIComponent(f), rest]) } catch {}
  const all = ways.map(([f, rest]) => ({ file: path.resolve(folder || '\\', f), rest })).filter((x) => !x.file.startsWith('\\\\') || (folder && inside(x.file, folder)))
  const hit = all.find((x) => there(x.file))
  if (hit) return !link && !full && there(hit.file).isDirectory() && !/[\\/]/.test(s) ? null : hit
  // Nothing is there. A plain name of a page or a path still means a file, "example.com/a.html" does not.
  return link || full || /^\.{1,2}[\\/]|\\/.test(s) || (PAGE.test(ways.at(-1)[0]) && !/^[^\\/]*\.[^\\/]*[\\/]/.test(s)) ? all.at(-1) : null
}
// The file itself, or in plain words why it does not open.
function open(raw, folder) {
  const got = find(raw, folder)
  if (!got) return null
  if (got.error) throw Error(got.error)
  let { file, rest } = got, s = there(file)
  if (s?.isDirectory()) {
    const pages = fs.readdirSync(file).filter((f) => /\.html?$/i.test(f)), first = pages.find((f) => /^index\.html?$/i.test(f)) || (pages.length === 1 && pages[0])
    if (!first) throw Error(pages.length ? `${path.basename(file)} is a folder with several pages: ${pages.slice(0, 8).join(', ')}. Open one of them.` : `${path.basename(file)} is a folder without a page. Give the file.`)
    file = path.join(file, first); s = there(file)
  }
  if (!s) {
    let near = []
    try { near = fs.readdirSync(path.dirname(file)).filter((f) => PAGE.test(f)).slice(0, 8) } catch {}
    throw Error(`${path.basename(file)} does not exist, so nothing was opened. ${near.length ? 'Pages in that folder: ' + near.join(', ') + '. ' : ''}Only if you showed this very page in the chat before, save it with write and open it then. Never make one up.`)
  }
  if (!SHOWN.test(file) && !require('./doc-page.cjs').shows(file)) throw Error(`${path.basename(file)} is not something the browser can show, so nothing was opened. It shows pages, pictures, PDF, Excel, Word, PowerPoint and text files, sound and video. No other way opens it there either.`)
  return { file: fs.realpathSync.native(file), rest, own: !!folder && inside(fs.realpathSync.native(file), fs.realpathSync.native(folder)) }
}
// The folder that is served: the one of the file. A page of the project that uses "../style.css" needs the one above too.
function base(file, folder) {
  let dir = path.dirname(file)
  if (!folder || !/\.html?$/i.test(file)) return dir
  let up = 0
  try { for (const m of fs.readFileSync(file, 'utf8').matchAll(/["'(]\s*((?:\.\.\/)+)/g)) up = Math.max(up, m[1].length / 3) } catch {}
  const top = fs.realpathSync.native(folder)
  while (up-- > 0 && inside(path.dirname(dir), top)) dir = path.dirname(dir)
  return dir
}
module.exports = { find, open, base, marked }
