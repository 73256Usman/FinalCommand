'use strict'
// "Open it in the browser", "show me the excel here": which file of this chat is meant. The last one that was made or
// used and that fits the words. The app opens it at once, so that nobody has to guess what "it" is.
const fs = require('node:fs'), path = require('node:path')
const FILE = /(?:[a-z]:[\\/][^\r\n"'<>|*?`]{1,300}?|(?<![\w.\-/\\@])(?:[\w-]+[\\/])*[\w][\w ()-]{0,80}?)\.(?:html?|svg|png|jpe?g|gif|webp|pdf|xls[xm]?|csv|tsv|doc[xm]|od[tsp]|rtf|epub|eml|msg|ppt[xm]|txt|md|json|mp3|wav|mp4|webm)\b(?!\.\w)/gi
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
// "So I can check it" only says why.
const BARE = new RegExp(String.raw`^\W*(?:(?:ok(?:ay)?|yes|now|and|then|please|pls|plz|can you|could you|u|just|hey)[, ]+)*(?:open|show|display|preview)(?: me)? (?:it|this|that|the (?:file|page|pdf|picture|image|site|website|presentation|slides?|deck|power ?point|spr[ea]+d[ -]?sh?[ea]+ts?|sheet|workbook|excel|csv|document|doc))(?: (?:up|again|now|please|pls|to me|for me|here))*`
  + String.raw`(?:,? (?:(?:so|so that|and|because|cause|cuz) )?(?:(?:i|we) (?:can |could |may |want to |wanna |need to )?|let me |for me to |to )(?:check|see|view|read|test|try|play|use|review|verify|inspect|proofread|go through|(?:have|take) a look(?: at)?|look(?: at| through| over)?)(?: (?:it|this|that|them))?(?: (?:out|over|through|first|myself|quickly|now|again|please|pls))*)?\W*$`, 'i')
// "Add a column and open it in the browser": the change comes first, and the file is opened as it is then. "Make it open in the browser" changes nothing.
const POLITE = String.raw`^\W*(?:(?:please|pls|plz|now|then|also|first|can you|could you|would you|will you|i (?:want|need) you to|just|ok(?:ay)?|yes|hey|hi|and|u)[, ]+)*`
const EDITS = new RegExp(POLITE + String.raw`(?:(?:add|append|insert|edit|change|update|modify|fix|correct|repair|rename|replace|remove|delete|drop|sort|filter|format|reformat|restyle|style|colou?r|polish|improve|clean(?: up)?|highlight|bold|adjust|extend|shorten|rewrite|redesign|expand|swap|merge|include|set(?! up\b)|move(?! (?:to|on)\b)|(?:use|switch to)(?! (?:the|your|my) (?:[\w-]+ )?browser\b)|give (?:it|the|all|every|each)|turn (?:it|the|all|every|each)|put (?!(?:it|this|that|them)\b))\b`
  + String.raw`|make (?:(?:it|this|that|them|all|every|each)\b(?! (?:open|show|up|in|on|into)\b)|the\b.*\b(?:\w{2,}er|more|less|bold|dark|light|red|blue|green|yellow|black|white|gr[ae]y|round(?:ed)?|sticky|clickable|sortable|responsive|visible|cent(?:er|re)d)\b))`, 'i')
// Such a request makes, fetches or starts something, and "it" is that and no file of before.
const MAKES = new RegExp(POLITE + String.raw`(?:(?:make|create|build|write|generate|draw|plot|design|draft|prepare|produce)\b(?! (?:it|this|that|them)\b)|(?:convert|export|translate|calculate|compute|start|run|launch|restart|rebuild|install|set up|compile|download|fetch|unzip|unpack|clone)\b)`, 'i')
const PARTS = /\s*(?:[,;]\s|[.!]\s|\b(?:and then|then|and)\b)\s*/i
const NOT = /\b(?:how (?:do|can|would|to)|why|don['’]?t|do not|never|without|instead of|close|not open|https?:|www\.)\b|\bin (?:chrome|edge|firefox|excel|word|safari)\b/i
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))

// "Open sent.msg so that I can see it": no other view here shows a mail, and the model only read it and said that it was open.
const MAIL = /(?:\b(?:the|my|this|that) )?(?:\b(?:e-?mail|mail|message|file) )?(?:"[^"\n]{1,200}\.(?:eml|msg)"|(?:[a-z]:[\\/])?(?:[\w-]+[\\/])*[\w-]+(?:\.[\w-]+)*\.(?:eml|msg)\b)/i
const asked = (ask) => {
  const s = String(ask || '').trim()
  if (!s || s.length > 200 || NOT.test(s)) return ''
  const parts = s.split(PARTS), before = parts.slice(0, Math.max(0, parts.findIndex((p) => (HERE.test(p) && (SHOW.test(p) || THING.test(p))) || BARE.test(p))))
  if (before.some((p) => MAKES.test(p) && !EDITS.test(p))) return ''
  if (before.some((p) => EDITS.test(p))) return 'after'
  if (HERE.test(s) && (SHOW.test(s) || THING.test(s))) return THING.test(s) || KINDS.some(([w]) => w.test(s.replace(HERE, ' '))) || s.search(FILE) >= 0 ? 'browser' : ''
  return BARE.test(s) || (MAIL.test(s) && BARE.test(s.replace(MAIL, 'the file'))) ? 'bare' : ''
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
  // "Add the numbers from sales.csv to the page": a file that is named may only be the source, and nobody here knows which one is meant.
  if (hit && how === 'after' && /[\w-]\.[a-z]\w{1,4}\b/i.test(ask)) return null
  if (hit && how === 'after') return { note: `The person means ${path.basename(hit)}. First make the change in it that the request asks for, with the tool that fits this file, and keep everything else in it. Once it is saved, open it with web_browser, action "open", so that the person sees it as it is then.` }
  if (hit && (how === 'browser' || /\.(?:html?|svg|pdf|png|jpe?g|gif|webp)$/i.test(hit) || require('./doc-page.cjs').shows(hit))) return { tool: 'web_browser', input: { action: 'open', url: hit }, more: MORE.test(String(ask).slice(String(ask).search(HERE)).replace(HERE, '')) }
  const last = before.findLast((m) => m.role === 'assistant' && text(m).trim())
  if (hit || own || how !== 'browser' || (kind && !/\b(?:page|site|html)\b/i.test(ask)) || !last || !tools.has('write')) return null
  return { note: NOTE }
}
// "Open it in the browser and add a total": opening it is only the first half.
const MORE = /^\W*(?:and|then|also)\s+(?:(?:then|also|please|pls)\s+)*(?:tell|say|find|list|sum\w*|calculate|check (?:if|whether|that|the|for)|compare|give|make|change|fix|add|write|count|explain|save|create|remove|delete|sort|update|edit|replace|rename)\b/i
const NOTE = 'The person means what this chat showed last. No file of it exists yet, so there is nothing to open. Save it now as one complete page with write (an .html file with a short clear name, with the look that was asked for), then open that file with web_browser. Open nothing else: no address, no other file and nothing from a memory.'
// One mail is named. Such a request says itself which file it means, also without the word browser.
const mail = (ask) => (String(ask || '').match(new RegExp(MAIL.source, 'gi')) || []).length === 1
module.exports = { start, asked, files, mail }
