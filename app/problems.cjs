'use strict'
// What went wrong in the app, kept on this PC only. A report is a text the person reads, changes and sends
// on GitHub. It holds the app, the PC and the error, and never chats, files, names or folders.
const fs = require('fs'), os = require('os'), path = require('path')
const REPO = '73256Usman/FinalCommand', KEEP = 12, LONG = 6800
const KINDS = {
  start: 'The app could not open',
  app: 'An error inside the app',
  view: 'The chat view stopped',
  window: 'The window stopped',
  graphics: 'The graphics card stopped drawing',
  engine: 'The model stopped or did not start',
  closed: 'The app closed without a warning',
  voice: 'The voice stopped or did not start',
}
const plain = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// Folder names of the person that are ordinary words would only blot out harmless text.
const COMMON = /^(?:user|users|admin|administrator|owner|home|public|default|desktop|test|app|error|windows|model|chat)$/i
function names() {
  let user = ''
  try { user = os.userInfo().username } catch {}
  const all = [user, path.basename(os.homedir()), os.hostname(), process.env.USERNAME, process.env.COMPUTERNAME, process.env.USERDOMAIN].filter(Boolean)
  // "anna.berg" also stands for "Anna Berg" and for each half.
  return [...new Set(all.flatMap((n) => [n, ...n.split(/[\s._()@'’-]+/)]))].filter((n) => n.length > 2 && !COMMON.test(n)).sort((a, b) => b.length - a.length)
}
// Words between quotes can come from a file or a chat. Only the names a program error is about may stay.
const quoted = (t) => t.replace(/(\b(?:reading|setting|property|identifier|token|code:|type|argument is) )?(["'`])((?:(?!\2)[^\n\\]|\\.){1,})\2/g, (all, lead, q, inside) => (lead && /^[A-Za-z_$][\w$]{0,30}$/.test(inside) ? all : (lead || '') + q + '…' + q))
function clean(text, root = path.resolve(__dirname, '..')) {
  let t = String(text ?? '').replace(/\u001b\[[\d;]*m/g, '').replace(/\r/g, '').replace(/file:\/\/\/?/gi, '')
  // Our own files are named from the app folder on, so that the place of an error stays readable.
  const own = plain(root).replace(/\\\\|\//g, '[\\\\/]+')
  t = t.replace(new RegExp(own + '[\\\\/]+((?:app|setup|docs|runtime)[\\\\/][\\w@.\\\\/-]+)', 'gi'), (_, p) => '\u0001' + p.replace(/\\+/g, '/') + '\u0001')
  // A name can hold an apostrophe, so a path in quotes goes as a whole first, up to the quote that ends it. Text may follow behind it.
  t = t.replace(/(["'`])(?:[a-z]:[\\/]|\\\\)[^\n]*?\1(?=\s+->|[ ,.;:)]*$)/gim, '$1…$1').replace(/(["'`])(?:[a-z]:[\\/]|\\\\)[^\n]*?\1(?![\p{L}\d])/giu, '$1…$1')
  t = quoted(t)
  t = t.replace(/\b[a-z][a-z\d+.-]{1,12}:\/\/[^\s"'<>)]+/gi, '<link>').replace(/[^\s@<>"'(]+@[^\s@<>"')]+\.[a-z]{2,}/gi, '<address>')
  // A folder can hold spaces, so everything up to the end of the line or the place in the file goes.
  t = t.replace(/(?:\b[a-z]:[\\/]|\\\\[\w?.])(?:[^\n"'`<>|\u0001]|(?<=[\p{L}\d])'(?=[\p{L}\d]))*?(?=(?::\d+){1,2}\)?(?:\s|$)|["`<>|\u0001\n]|(?<![\p{L}\d])'|'(?![\p{L}\d])|$)/giu, '<path>')
  t = t.replace(/(?<![\w<./])\/(?:home|Users|mnt|media|tmp|var)\/[^\n"'`]*/g, '<path>')
  t = t.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b(?!\.)/g, '<address>').replace(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{24,}\b/gi, '<key>').replace(/\b(?:sk|ghp|gho|hf|xox[a-z])[-_][\w-]{8,}/gi, '<key>')
  for (const n of names()) t = t.replace(new RegExp('(?<![\\p{L}\\d])' + plain(n) + '(?![\\p{L}\\d])', 'giu'), '<name>')
  return t.replace(/\u0001/g, '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '')
}
class Problems {
  constructor({ root, folder, version = '0', now = Date.now, boot = () => Date.now() - os.uptime() * 1000 }) {
    Object.assign(this, { root, version, now, boot })
    this.file = path.join(folder, 'problems.json')
    this.open = path.join(folder, 'running.json')
    this.list = []
    this.fresh = null
    try { this.list = JSON.parse(fs.readFileSync(this.file, 'utf8')).filter((p) => KINDS[p.kind] && typeof p.text === 'string').slice(-KEEP) } catch {}
  }
  // The mark is there while the app runs. Still there at the next start means that nobody closed it properly.
  begin() {
    let before = null
    try { before = JSON.parse(fs.readFileSync(this.open, 'utf8')) } catch {}
    // A power cut or a restart of the PC ends every program, and that is no fault of the app.
    if (before?.time > this.boot() + 1000) this.note('closed', before.last || 'It was running for ' + Math.max(1, Math.round((before.seen - before.time) / 60000)) + ' min.')
    this.started = this.now()
    this.alive()
  }
  alive() {
    try {
      fs.mkdirSync(path.dirname(this.open), { recursive: true })
      fs.writeFileSync(this.open, JSON.stringify({ time: this.started, seen: this.now() }))
    } catch {}
  }
  end() { try { fs.rmSync(this.open, { force: true }) } catch {} }
  note(kind, what) {
    try {
      const text = clean(what?.stack || what?.message || what, this.root).split('\n').filter((l) => !/node:internal|node_modules/.test(l)).slice(0, 12).join('\n').slice(0, 1500).trim()
      if (!KINDS[kind] || !text) return
      const same = this.list.find((p) => p.kind === kind && p.text === text && p.version === this.version)
      if (same) Object.assign(same, { time: this.now(), times: (same.times || 1) + 1 })
      else this.list.push({ kind, text, time: this.now(), version: this.version })
      this.list = this.list.sort((a, b) => a.time - b.time).slice(-KEEP)
      this.fresh = kind
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      fs.writeFileSync(this.file, JSON.stringify(this.list))
    } catch {}
  }
  seen() { this.fresh = null }
  // Most plain errors are answers to the person, such as "Please wait". A slip in the program has its own kind.
  slip(e) { return ['TypeError', 'ReferenceError', 'RangeError', 'SyntaxError', 'AssertionError'].includes(e?.name) && !/JSON|URL/.test(e.message || '') }
  recent() { return this.list.filter((p) => this.now() - p.time < 14 * 864e5).reverse() }
  // The last lines of the engine that speak of trouble. It never writes down what a chat says.
  engine() {
    try {
      const f = path.join(this.root, 'logs', 'engine.log'), size = fs.statSync(f).size, b = Buffer.alloc(Math.min(size, 60000)), h = fs.openSync(f, 'r')
      try { fs.readSync(h, b, 0, b.length, size - b.length) } finally { fs.closeSync(h) }
      return clean(b.toString('utf8'), this.root).split('\n').filter((l) => /^[\d.]+ E |\berror\b|out of memory|failed to|unable to|ggml_abort|exception/i.test(l) && !/Invalid API Key/i.test(l)).slice(-6).map((l) => l.slice(0, 220))
    } catch { return [] }
  }
  text({ hardware: h, model, ctx, loaded, options = {} } = {}) {
    const gb = (mib) => (mib / 1024).toFixed(1).replace(/\.0$/, '') + ' GB', cards = (h?.gpus?.length ? h.gpus : h?.gpu ? [h.gpu] : []).map((g) => g.name + (g.shared ? ' (shares the memory)' : ', ' + gb(g.total)))
    const at = (t) => new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC', list = this.recent()
    const lines = [
      'App: ' + this.version,
      'Windows: ' + os.release(),
      'Processor: ' + (os.cpus()[0]?.model || 'unknown').trim(),
      'Memory: ' + gb(os.totalmem() / 1048576),
      'Graphics: ' + (cards.join(' and ') || (h ? 'none found' : 'not checked yet')),
      'Model: ' + (model ? model + (loaded ? ', ' + ctx + ' context' : ', not loaded') : 'none'),
      'Settings: ' + [options.backend || 'auto', options.fullAccess ? 'Full access' : 'Ask'].filter(Boolean).join(', '),
    ].map((l) => clean(l, this.root))
    if (list.length) {
      lines.push('', 'What the app noticed:')
      for (const p of list) {
        const next = `\n${at(p.time)}: ${KINDS[p.kind]}${p.times > 1 ? ` (${p.times} times)` : ''}${p.version !== this.version ? ', in version ' + p.version : ''}\n\`\`\`\n${p.text.replace(/```/g, "'''")}\n\`\`\``
        if (lines.join('\n').length + next.length > 3600) break
        lines.push(next)
      }
    }
    const engine = this.engine()
    if (engine.length && list.some((p) => p.kind === 'engine')) lines.push('', 'Engine:', '```', ...engine, '```')
    return lines.join('\n')
  }
  title(words) {
    const said = String(words || '').trim().split(/\n|(?<=[.!?])\s/)[0].slice(0, 90)
    return said || (this.recent()[0] ? KINDS[this.recent()[0].kind] : 'A problem in the app')
  }
  // GitHub opens with everything filled in. Only the person can press Submit there.
  link(words, text) {
    const page = (body) => `https://github.com/${REPO}/issues/new?` + new URLSearchParams({ title: this.title(words), body })
    let body = [String(words || '').trim(), String(text || '').trim()].filter(Boolean).join('\n\n---\n'), url = page(body)
    while (url.length > LONG && body.length > 200) url = page((body = body.slice(0, Math.floor(body.length * 0.9)).replace(/[\ud800-\udbff]$/, '')) + '\n…' + ((body.match(/^```/gm) || []).length % 2 ? '\n```' : ''))
    return url
  }
}
module.exports = { Problems, clean, KINDS }
