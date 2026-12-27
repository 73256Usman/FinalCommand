'use strict'
// "Make it look better", "add a chart and make the headers and numbers look way cleaner", "with proper currency formatting": the wish about a
// workbook that comes most often. Small models wrote long scripts for it that failed, or that took the currency away. fc_look.py does it in one
// line, and the app takes this step by itself.
const fs = require('node:fs'), path = require('node:path')
// "Better" and "good" speak of the look only beside that word. The others do so on their own.
const NICE = String.raw`(?:nice|nicer|nicely|clean|cleaner|pretty|prettier|beautiful\w*|professional\w*|polished|modern\w*|presentable|neat|neater|tidy|tidier|fancy|fancier|sleek\w*|readable|legible|appealing|elegant\w*|less (?:ugly|plain|boring|messy)|schöner|schön|hübscher|hübsch|übersichtlicher|übersichtlich|ordentlich\w*|professioneller)`
const MORE = String.raw`(?:(?:way|much|a (?:lot|bit|little)|more|really|very|even|super|far|so|all|viel|etwas)\s+)*`
const LOOK = new RegExp([
  String.raw`\b(?:make|get|have|let|want|need|should|must|could|can|to|give|lass|soll\w*|mach\w*)\b(?:[^.!?\n]|\.(?=\S)){0,90}?\b(?:look|aussehen)\s+(?:like\s+(?:an?\s+)?)?${MORE}(?:${NICE}|better|good|great|cool|cooler|premium|sharp\w*|besser|gut)\b`,
  String.raw`\b(?:besser|${NICE})\s+(?:aussehen|aussieht)\b`,
  String.raw`\b(?:make|mach\w*)\s+(?:it|this|that|them|sie|es|das|(?:the|my|our|this|that|die|den)(?:\s+[\w-]+){1,6}?)\s+${MORE}${NICE}\b(?!\s+(?:data|list|rows|csv|copy|version of the data))`,
  String.raw`\b(?:spruce|dress|pretty|jazz)\s+(?:(?:it|this|that|them|(?:the|my|our)(?:\s+[\w-]+){1,4}?)\s+)?up\b`,
  String.raw`\b(?:clean|tidy)\s+up\s+(?:the|its|my)\s+(?:(?:number|cell|header|currency|whole|overall)\s+)*(?:look|format\w*|layout|design|styl\w*|headers?|headings?)\b`,
  String.raw`\b(?:beautify|restyle|re-?format|style|polish|format)\s+(?:it|this|that|them|(?:the|my|our|this)\s+(?:[\w-]+\s+)?(?:sheets?|spreadsheet|spreedsheet|workbook|budget|excel|table|tracker))\b(?!\s+(?:as|to|into)\b)`,
  String.raw`\b(?:improve|upgrade|fix|enhance|redo|better|nicer|cleaner|proper|professional|verbesser\w*)\s+(?:(?:the|its|my|die|das)\s+)?(?:(?:overall|visual|currency|number|cell|whole)\s+)*(?:look|format(?:ting|ierung)|layout|design|styl(?:e|ing)|appearance|aussehen)\b`,
].join('|'), 'iu')
const NOT = /\b(?:don['’]?t|do not|never|without|no need to|keep|leave|how (?:do|can|would|to|does)|why|what|which|should i)\b[^.!?\n]{0,40}\b(?:look|format\w*|styl\w*|layout|design|pretty|nice\w*|clean\w*)\b/i
// These have a look of their own, or are something else than a workbook.
const ELSE = /\b(?:power ?point|pptx?|slides?|decks?|presentation|word|docx?|document|letter|resume|cv|report|memo|pdf|html|css|web ?(?:page|site|app)|website|page|site|landing|app|dashboard|ui|game|button|code|function|script|logo|picture|image|photo|png|jpe?g|svg|readme|markdown|email|essay|text|story|poem|csv|json)\b/i
const BOOK = /\b(?:excel|xls[xm]?|spr[ea]+d[ -]?sh?[ea]+ts?|sheets?|work ?book|tracker|budget|table|tabelle|columns?|rows?|cells?|headers?|headings?|numbers?|currency|totals?)\b/i
// What the look does not cover. The person wants something else in the file as well, and that comes first.
const CHANGE = /\b(?:add|insert|append|include|remove|delete|drop|rename|replace|sort|filter|merge|split|calculate|compute|sum|total up|fill in|update|correct|move|copy|translate|convert|export|save (?:it )?as|combine|hinzu\w*|entfern\w*|lösch\w*)\b(?!\s+(?:(?:a|an|some|the|also|me|one|nice|simple|matching|proper|better|good|another|pie|bar|line)\s+)*(?:charts?|graphs?|diagramm?s?|plots?|currency|dollar|euro|colou?rs?|styl\w*|format\w*|borders?|look|gridlines?|headers? (?:colou?r|styl)))/i
const COLOR = /\b(blue|navy|green|teal|purple|red|orange|brown|pink|gr[ae]y|black|dark|blau|grün|rot|lila|grau)\b/i
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
const sign = (ask) => (/€|\beuros?\b|\beur\b/i.test(ask) ? '€' : /£|\bpounds?\b|\bgbp\b/i.test(ask) ? '£' : /₹|\brupees?\b|\binr\b/i.test(ask) ? '₹' : /¥|\byen\b|\bjpy\b/i.test(ask) ? '¥' : /\$|\bdollars?\b|\busd\b/i.test(ask) ? '$' : '')
const wants = (ask) => { const s = String(ask || ''); return s.length <= 600 && LOOK.test(s) && !NOT.test(s) }
// The workbook that is meant: the one that is named, or the last file of this chat.
function book(ask, before, folder) {
  const own = [...String(ask).matchAll(/(?:[a-z]:[\\/][^\r\n"'<>|*?`]{1,300}?|[\w][\w ()\\/-]{0,80}?)\.(xls[xm]|\w{2,5})\b/gi)].map((m) => m[0])
  const { files } = require('./open-again.cjs'), list = files(own.length ? [{ role: 'user', content: ask }] : before, folder)
  if (own.length) return list.length === 1 && /\.xls[xm]$/i.test(list[0]) ? list[0] : ''
  const last = list[0]
  // "It" is the file that this chat worked on last. With words such as "sheet" or "headers" it is the last workbook.
  return /\.xls[xm]$/i.test(last || '') ? last : BOOK.test(ask) ? list.find((f) => /\.xls[xm]$/i.test(f)) || '' : ''
}
// "given" are the attached tables. They are copies to read, so the new look goes into the folder of the project.
// { act, tool, page, note } for a request that is only about the look, { note } when more is to be done, or null.
function first(ask, before, folder, tools, given = null) {
  if (!tools?.has('run_python') || !wants(ask)) return null
  const said = String(ask), bare = said.replace(/[\w-]+\.xls[xm]\b/gi, ' ')
  if (ELSE.test(bare) && !/\b(?:excel|xls[xm]?|spr[ea]+d[ -]?sh?[ea]+ts?|work ?book)\b/i.test(said)) return null
  const file = given ? given.length === 1 && /\.xls[xm]$/i.test(given[0].name) && given[0].file : folder && book(said, before, folder)
  if (!file) return null
  try { if (fs.statSync(file).size > 15e6) return null } catch { return null }
  const { wish } = require('./sheet-charts.cjs'), inner = path.relative(folder, file), name = given || inner.startsWith('..') || path.isAbsolute(inner) ? file : inner, shown = given ? given[0].name : path.basename(file), out = given ? free(folder, shown) : '', chart = wish(said), coin = require('./sheet-extras.cjs').coin(said)
  const money = sign(said) || (/\b(?:currenc\w+|money|währung\w*)\b/i.test(said) && !used(file) ? coin : ''), color = COLOR.exec(bare)?.[1].toLowerCase()
  const code = `from fc_look import tidy\ntidy(${JSON.stringify(name.replaceAll('\\', '/'))}${out ? `, out=${JSON.stringify(out)}` : ''}${money ? `, currency="${money}"` : ''}${color ? `, color="${color}"` : ''}${chart ? `, chart=${/^(?:pie|bar|line)$/.test(chart) ? `"${chart}"` : 'True'}` : ''})`
  if (CHANGE.test(bare)) return { act: true, note: `The person means ${shown}. Make the changes in the rows and cells first, ${out ? `and save them as ${out}` : 'in that same file'}. After that this one line in run_python gives it its look (headings, totals, amounts, dates, widths${chart ? ', the chart' : ''}), so write no styles yourself: ${(out ? code.replace(JSON.stringify(name.replaceAll('\\', '/')), JSON.stringify(out)).replace(`, out=${JSON.stringify(out)}`, '') : code).replace('\n', '; ')}` }
  return { act: true, tool: 'run_python', page: { tool: 'run_python', input: { code } }, note: `The person means ${shown}, and the app has given it a clean look in this step: headings, totals, amounts, dates and widths on every sheet${chart ? ', and the chart' : ''}. The result says what was done. Do it no second time and write no styles yourself. Only if the request names something that is not done yet, such as one certain color or column, do just that with run_python. Then say in one or two sentences what is different now, and only what the result says.` }
}
// A name in the folder that no other file has.
function free(folder, name) {
  const { name: stem, ext } = path.parse(name)
  for (let n = 1; ; n++) { const f = n === 1 ? name : `${stem} new look${n > 2 ? ' ' + (n - 1) : ''}${ext}`; if (n > 50 || !fs.existsSync(path.join(folder || '.', f))) return f }
}
// Whether the workbook shows money with a sign already. That sign stays then.
function used(file) {
  try { return /formatCode="[^"]*(?:\[\$|[$€£¥₹])/.test(require('./defects.cjs').unzip(file).read('xl/styles.xml')) } catch { return false }
}
module.exports = { first, wants }
