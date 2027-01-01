'use strict'
// An answer names a file of the project by its name, and an attached one too. The model is told so (tidy.cjs), but a small one often copies
// the whole Windows path that stands in its context, also as file://G:\... (issue 362). Here such a path is cut before it is shown.
// Code blocks, commands, paths outside the project, and a chat whose person asked for paths or typed this one stay as they are.
const fs = require('node:fs'), path = require('node:path')
const { typed } = require('./places.cjs')
const WANTED = /\b(?:file)?paths?\b|\b(?:which|what|whole|full|exact|file) (?:folder|directory|drive|location)\b|\bwhere\b[^.!?\n]{0,60}(?:\b(?:sav\w*|stored?|put|files?|folders?|documents?|located|kept|find|open|dis[ck]|drive|pc|computer|(?:is|was) (?:it|that)|(?:are|were) (?:they|those))\b|\w\.[a-z]\w{1,4}\b)/i
const AGAINST = /\b(?:no|without|hide|skip|remove|drop|avoid|stop)\b[^.!?\n]{0,30}\bpaths?\b|\b(?:don['’]?t|do not|never)\b[^.!?\n]{0,15}\b(?:show|give|write|print|use|include|need|want|tell|put|list)\b[^.!?\n]{0,30}\bpaths?\b/i
const SEP = '[\\\\/]+'
const text = (m) => (typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map((p) => p?.text || '').join('\n') : '')
const safe = (c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// A folder as a model writes it: either slash, one or two of them, and a space also as %20. encodeURIComponent leaves brackets as they are, and "C:\\Users\\ana(pc)"
// was not found then, because a bracket means something else in a pattern.
const coded = (c) => { const s = encodeURIComponent(c); return s === c ? '%' + c.charCodeAt(0).toString(16) : s }
const folder = (f) => (/^[\\/]/.test(f) ? SEP : '') + f.toWellFormed().split(/[\\/]+/).filter(Boolean)
  .map((part) => [...part].map((c) => (/[\w.-]/.test(c) ? safe(c) : `(?:${safe(c)}|${coded(c)})`)).join('')).join(SEP)
const plain = (s) => { try { return decodeURIComponent(s) } catch { return s } }

// A small model also drops or bends a folder on the way: "workspace\\Projects%203\\clean.csv" for "workspace\\Projects\\Office 3\\clean.csv" (issue 412).
// Such a link leads nowhere. Where nothing lies at that place and the project has the file, it is meant. What exists elsewhere stays as it is.
function strays(project, before) {
  // The folder of the app, if the project lies in it, and the one that holds the project. A whole drive says nothing.
  const parts = (f) => f.split(/[\\/]+/).filter(Boolean), up = project ? path.win32.dirname(project) : '', own = /^(.+)[\\/]workspace[\\/]/i.exec(project || '')?.[1]
  const tops = [own, up].filter((f) => f && parts(f).length > 1).map(folder)
  if (!tops.length) return null
  const NAME = '[^\\\\/\\n<>"|?*:`]', re = new RegExp(before + `(?:${tops.join('|')})${SEP}(?:${NAME}{1,80}${SEP}){0,8}?${NAME}{1,120}?\\.[a-z]\\w{0,4}(?!\\w|[.-]\\w)`, 'gi')
  const isFile = (f) => { try { return fs.statSync(f).isFile() } catch { return false } }
  // The path inside the project, in the letters of the model, or undefined.
  const find = (said) => {
    const bare = said.replace(/^file:\/{0,3}/i, ''), local = /^[a-z]:/i.test(bare) ? bare : '/' + bare.replace(/^[\\/]+/, '')
    if (isFile(plain(local))) return
    const steps = bare.split(/[\\/]+/).filter(Boolean)
    for (let i = 1; i < steps.length; i++) if (isFile(path.join(project, ...steps.slice(i).map(plain)))) return steps.slice(i).join('/')
    const all = require('./file-place.cjs').all(project, plain(steps.at(-1)))
    return all.length === 1 ? path.relative(project, all[0]).replaceAll('\\', '/') : undefined
  }
  return { re, find }
}

function cleaner(project, home) {
  const before = '(?<![\\w:/\\\\.=-])(?:file:/{0,3})?', stray = strays(project, before)
  const own = project && project.split(/[\\/]+/).filter(Boolean).length > 1 ? folder(project) : ''
  const inside = own && new RegExp(before + own + SEP + '(?=[^\\s\\\\/`\'")>*]|\\*[.\\w])', 'gi')
  // The folder itself. "...\Office" is also how "...\Office 2\plan.xlsx" begins, and that is another one.
  const itself = own && new RegExp(before + own + '[\\\\/]*(?!\\.?[\\p{L}\\p{N}_-])(?![^\\n.,;:]*[\\\\/])', 'giu')
  const label = own && project.split(/[\\/]+/).filter(Boolean).at(-1)
  // The store of uploads: two folders with the checksum, then the file.
  const upload = new RegExp(before + folder(home) + SEP + ['attachments', 'v1', 'files'].join(SEP) + SEP + `(?:[^\\\\/\\s<>]+${SEP}){2}`, 'gi')
  // "back" is what stands in front of it. It tells a path from the middle of an address, and was shown already.
  const cut = (s, back = '') => {
    const drop = (t, re, by = '') => t.replace(re, (m, at) => (at < back.length ? m : by))
    s = drop(back + s, upload)
    if (own) s = drop(drop(s, inside), itself, label)
    return (stray ? s.replace(stray.re, (m, at) => (at < back.length ? m : stray.find(m) || m)) : s).slice(back.length)
  }
  // What a link leads to, or undefined when the path is none of these. An upload does not lie in the project, so only its name is left,
  // in the form that the page finds and opens (workspace-preload.cjs).
  const first = (s, re) => s.replace(re, (m, at) => (at ? m : ''))
  const to = (s) => {
    const name = first(s, upload)
    if (name !== s) return { name: plain(name).replace(/(?:#.*|:\d+(?:[:-]\d+)?)$/, '') }
    const rest = own ? first(s, inside) : s
    if (rest !== s) return { at: rest.replace(/\\+/g, '/') }
    if (s && own && first(s, itself) === '') return { at: './', name: label }
    const [, file, line] = /^(.*?)((?:#.*|:\d+(?:[:-]\d+)?)?)$/.exec(s) || [], found = stray && file && first(file, stray.re) === '' && stray.find(file)
    if (found) return { at: found + line }
  }
  // In code only a path that stands alone. With something behind it, it is a command.
  const whole = (s) => { const t = !/\s--?\w|\s["'&|>]|\.[a-z]\w{0,4}\s/i.test(s) && to(s); return t && (t.name || t.at) }
  const link = (all, picture, said, angle, bare, title = '') => {
    const t = to(angle ?? bare)
    if (!t) return `${picture}[${cut(said)}](${all.slice(picture.length + said.length + 3)}`
    if (t.at) return `${picture}[${cut(said)}](<${t.at}>${title})`
    // A picture is shown in its place, so nobody reads where it lies.
    if (picture) return all
    const words = cut(said).replace(/^[*_`]+|[*_`]+$/g, '')
    return !words || words === t.name ? `\`${t.name}\`` : `${words} (\`${t.name}\`)`
  }
  const PART = /(`+)(?!`)([^\n]*?[^`\n])\1(?!`)|(!?)\[([^[\]\n]*)\]\((?:<([^<>\n]*)>|((?:[^()\n"]|\([^()\n]*\))*?))(\s+"[^"\n]*")?\s*\)|<((?:file:|[a-z]:[\\/]|[\\/])[^<>\n]+)>/gi
  const fix = (s, line) => {
    let out = '', at = 0
    for (const m of s.matchAll(PART)) {
      const [all, ticks, code, picture, said, angle, bare, title, alone] = m, t = ticks ? whole(code.trim()) : alone && to(alone)
      out += cut(s.slice(at, m.index), (line + s.slice(0, at)).slice(-8))
      if (ticks) out += t ? ticks + plain(t) + ticks : all
      else if (said !== undefined) out += link(all, picture, said, angle, bare, title)
      else if (!t) out += all
      else if (t.at && /^\s*\[[^\]]+\]:\s*$/.test(line + s.slice(0, m.index))) out += `<${t.at}>`
      else out += t.at ? `[${t.name || plain(t.at)}](<${t.at}>)` : `\`${t.name}\``
      at = m.index + all.length
    }
    return out + cut(s.slice(at), (line + s.slice(0, at)).slice(-8))
  }
  // From here on the line can still become a link, code or a path, so it waits. A path waits for the end of its line.
  const OPEN = [/`/, /!?\[[^[\]]*(?:\](?:\([^\n]*)?)?$/]
  const START = [new RegExp(`<?(?<![\\w:/\\\\.=-])(?:file:|[a-z]:[\\\\/]${/^[\\/]/.test(project || home) ? '|/' : ''})`, 'i'), /(?:<|!|(?<!\w))\w{0,4}:?$/]
  const ready = (s) => {
    const closed = s.replace(PART, (x) => ' '.repeat(x.length))
    const back = line.slice(-8), from = (n, by) => (n < 0 ? s.length : Math.max(0, n - by))
    return Math.min(...OPEN.map((re) => from(closed.search(re), 0)), ...START.map((re) => from((back + closed).search(re), back.length)))
  }
  let held = '', line = '', code = false
  const show = (s) => {
    const out = code || /^\s*(?:```|~~~)/.test(line + s) ? s : fix(s, line)
    line += s
    if (s.endsWith('\n')) { if (/^\s*(?:```|~~~)/.test(line)) code = !code; line = '' }
    return out
  }
  return {
    push: (s) => {
      const parts = (held + s).split(/(?<=\n)/)
      let out = ''
      held = parts.at(-1).endsWith('\n') ? '' : parts.pop()
      for (const p of parts) out += show(p)
      const n = code ? held.length : ready(held)
      if (n) { out += show(held.slice(0, n)); held = held.slice(n) }
      return out
    },
    end: () => { const rest = held; held = ''; return rest ? show(rest) : '' },
  }
}

// The newest message that says something about paths counts for the chat.
function wanted(messages, project) {
  const said = (messages || []).filter((m) => m?.role === 'user' && !/^\s*</.test(text(m))).map((m) => typed(text(m)))
  const last = said.findLast((t) => WANTED.test(t) || AGAINST.test(t))
  if (last) return !AGAINST.test(last)
  const own = project && new RegExp(folder(project), 'i')
  return !!own && said.some((t) => own.test(t))
}
function guard(stream, messages, project, home) {
  return wanted(messages, project) ? stream : require('./dashes.cjs').rewrite(stream, cleaner(project, home))
}
module.exports = { guard }
