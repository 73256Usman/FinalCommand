'use strict'
// "Open it in the browser", "show me the excel here": which file of this chat is meant. The last one that was made or
// used and that fits the words. The app opens it at once, so that nobody has to guess what "it" is.
const fs = require('node:fs'), path = require('node:path')
const FILE = /(?:[a-z]:[\\/][^\r\n"'<>|*?`]{1,300}?|(?<![\w.\-/\\@])(?:[\w-]+[\\/])*[\w][\w ()-]{0,80}?)\.(?:html?|svg|png|jpe?g|gif|webp|pdf|xls[xm]?|csv|tsv|doc[xm]|od[tsp]|rtf|epub|ppt[xm]|txt|md|json|mp3|wav|mp4|webm)\b(?!\.\w)/gi
const KINDS = [
  [/\b(?:excel|xlsx?|spr[ea]+d[ -]?sh?[ea]+ts?|sheets?|workbook|csv|tracker)\b/i, /\.(?:xls[xm]?|ods|csv|tsv)$/i],
  [/\bpdf\b/i, /\.pdf$/i],
  [/\b(?:word|docx?)\b/i, /\.(?:doc[xm]|odt|rtf)$/i],
  [/\b(?:slides?|power ?point|pptx?|presentation|deck)\b/i, /\.(?:ppt[xm]|odp)$/i],
  [/\b(?:html|web ?page|web ?site|page|site)\b/i, /\.html?$/i],
  [/\b(?:picture|image|photo|png|jpe?g|chart|diagram|logo)\b/i, /\.(?:png|jpe?g|gif|webp|svg)$/i],
]
const HERE = /\b(?:in|on|with|using|inside|to|into)\s+(?:(?:the|your|this|my|our|a|ur)\s+)?(?:(?:built[ -]?in|in[ -]?app|app(?:['’]s)?|own|side|final ?command(?:['’]s)?)\s+)*(?:browser|browser panel|side panel)\b/i
const SHOW = /\b(?:open|show|display|view|see|load|launch|preview|look at|pull up|bring up|put)\b/i
const THING = /\b(?:it|this|that|them|these|the (?:\w+ ){0,2}(?:file|page|site|website|list|excel|spr[ea]+d[ -]?sh?[ea]+ts?|sheet|workbook|csv|tracker|pdf|document|doc|word|slides?|presentation|deck|picture|image|chart|table|report|game|calculator|planner|app|result|one))\b/i
const BARE = /^\W*(?:(?:ok(?:ay)?|yes|now|and|then|please|pls|plz|can you|could you|u|just|hey)[, ]+)*(?:open|show|display|preview)(?: me)? (?:it|this|that|the (?:file|page|pdf|picture|image|site|website))(?: (?:up|again|now|please|pls|to me|for me|here))*\W*$/i
const NOT = /\b(?:how (?:do|can|would|to)|why|don['’]?t|do not|never|without|instead of|close|not open|https?:|www\.)\b|\bin (?:chrome|edge|firefox|excel|word|safari)\b/i
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))

const asked = (ask) => {
  const s = String(ask || '').trim()
  if (!s || s.length > 200 || NOT.test(s)) return ''
  if (HERE.test(s) && (SHOW.test(s) || THING.test(s))) return THING.test(s) || KINDS.some(([w]) => w.test(s.replace(HERE, ' '))) || s.search(FILE) >= 0 ? 'browser' : ''
  return BARE.test(s) ? 'bare' : ''
}
// The files that this chat speaks of, the newest first.
function files(before, folder) {
  const out = []
  for (const m of [...before].reverse()) {
    if (m.role === 'system' || (m.role === 'user' && /^\s*</.test(text(m)))) continue
    const said = [...(m.tool_calls || []).map((c) => String(c.function?.arguments || '')), text(m)].join('\n').replaceAll('\\\\', '\\').slice(0, 60000)
    for (const x of [...said.matchAll(FILE)].reverse()) {
      // A name with spaces may have caught words before it. The longest one that exists is right.
      const words = x[0].trim().split(' ')
      for (let i = 0; i < words.length; i++) {
        const f = path.resolve(folder || '\\', words.slice(i).join(' '))
        try { if ((folder || /^[a-z]:/i.test(words[i])) && fs.statSync(f).isFile()) { if (!out.includes(f)) out.push(f); break } } catch {}
      }
    }
    if (out.length > 30) break
  }
  return out
}
// The call that opens it, or a note when there is nothing yet that could be opened.
function start(ask, before, folder, tools) {
  const how = tools.has('web_browser') && asked(ask)
  if (!how) return null
  const own = String(ask).match(FILE), kind = KINDS.find(([w]) => w.test(String(ask).replace(HERE, ' ')))
  const list = files(own ? [{ role: 'user', content: ask }] : before, folder)
  const hit = (kind && list.find((f) => kind[1].test(f))) || (kind && !/\b(?:page|site|image|picture)\b/i.test(ask) ? null : list[0])
  // The last answer spoke of something else and made no file: "it" is that answer.
  const turn = before.slice(before.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(text(m))))
  const words = turn.map(text).join('\n'), about = (f) => words.toLowerCase().includes(path.basename(f).toLowerCase()) || path.parse(f).name.toLowerCase().split(/[^\p{L}\d]+/u).some((w) => w.length > 3 && words.toLowerCase().includes(w)) || KINDS.some(([w, e]) => e.test(f) && w.test(words))
  if (hit && how === 'browser' && !kind && !own && tools.has('write') && !turn.some((m) => m.tool_calls?.length) && words.length > 300 && !about(hit)) return { note: NOTE }
  if (hit && (how === 'browser' || /\.(?:html?|svg|pdf|png|jpe?g|gif|webp)$/i.test(hit))) return { tool: 'web_browser', input: { action: 'open', url: hit } }
  const last = before.findLast((m) => m.role === 'assistant' && text(m).trim())
  if (hit || own || how !== 'browser' || (kind && !/\b(?:page|site|html)\b/i.test(ask)) || !last || !tools.has('write')) return null
  return { note: NOTE }
}
const NOTE = 'The person means what this chat showed last. No file of it exists yet, so there is nothing to open. Save it now as one complete page with write (an .html file with a short clear name, with the look that was asked for), then open that file with web_browser. Open nothing else: no address, no other file and nothing from a memory.'
module.exports = { start, asked, files }
