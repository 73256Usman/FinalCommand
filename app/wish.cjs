'use strict'
// What a request asks for in plain words, kept for the tools, which only see their own call:
// whether totals are wanted, and which kinds of file.
const fs = require('node:fs'), path = require('node:path')
const TOTALS = /\b(?:(?:sub|grand )?totals?|sums?|add(?:s|ed)? (?:it|them|everything|all)?\s*up|altogether|in total|overall)\b/i, NONE = /\b(?:no|without|not) (?:any )?(?:totals?|sums?)\b/i
// "The total per month" is one number for each month. "Totals per person and per season" goes both ways.
const EACH = /\b(?:total|sum)s? (?:per|for each|for every|of each|by)\b/i, BOTH = /\b(?:totals\b.*\band|grand|overall|altogether|with totals)\b/i
// "How much did we earn?" is a question for the sum, too.
const MUCH = /\bhow much (?:did|do|does|have|has|will|would|is|are)\b.{0,30}\b(?:earn|spen[dt]|make|made|cost|pay|paid|owe|sell|sold|take in|bring in)\w*\b(?!.{0,12}\b(?:each|per)\b)|\bhow much (?:is|are|was|will|would) (?:that|it|this|they|all|everything)\b(?!.{0,12}\b(?:each|per)\b)/i
// "Add a total weekly volume column" names a column. It is no wish for a row with totals.
const totals = (ask) => { const s = String(ask || '').replace(/\b(?:sub|grand )?totals? (?:[\w-]+ ){1,3}columns?\b/gi, ' '); return !(TOTALS.test(s) || MUCH.test(s)) || NONE.test(s) ? '' : EACH.test(s) && !BOTH.test(s) ? 'each' : 'all' }
const where = (home, session) => path.join(home, 'temp', 'wish', String(session).replace(/[^\w.-]/g, '_') + '.json')
// seq: the number of the person's message, so that the same words said twice are two requests.
// careful: a wrong step in the answer can hurt somebody, or somebody is in danger ('alarm'), so the web search takes only pages of people who answer for them.
// on: { file, wish, lines, whole, adds }, for a change in a file: which one it is, the request before it where this one goes on with that and names none ("Take the heater
// off."), and what is to go and to come, as app/still-about.cjs has found it.
function save(home, session, ask, seq, careful, on) {
  if (!home || !session) return
  const old = load(session, home), said = String(ask || '').slice(0, 4000)
  const now = JSON.stringify({ before: old.ask === said ? old.before : [old.before, old.ask].filter(Boolean).join('\n').slice(-20000), seq: seq ?? old.seq, totals: totals(ask), kinds: require('./wanted-kind.cjs').wanted(ask).map((k) => k.ext[0]), ask: said, end: String(ask || '').length > 4000 ? String(ask).slice(-1000) : '', orders: require('./long-brief.cjs').orders(ask).join('\n').slice(0, 4000) || undefined, files: /\.(?:xlsx|csv|tsv|docx|pdf|pptx)\b/i.test(ask), careful: careful || undefined, on: on || undefined }), file = where(home, session)
  try { if (fs.readFileSync(file, 'utf8') === now) return } catch {}
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, now) } catch {}
}
// Searches of this step that hold something private from the chat, see told.cjs. The next step begins without them.
function hold(home, session, held) {
  const file = where(home, session), now = JSON.stringify({ ...load(session, home), held })
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, now) } catch {}
}
function load(session, home = process.env.DSH_HOME) {
  try { return JSON.parse(fs.readFileSync(where(home, session), 'utf8')) } catch { return { totals: '', kinds: [] } }
}
// "A clean 1-page review PDF", "keep it to one page": the whole file is meant. "One page per speaker" and "with a one-page summary" are something else.
const KIND = 'pdf|summary|r[eé]sum[eé]|cv|report|brief(?:ing)?|memo|overview|fl[iy]er|handout|(?:cheat|fact) ?sheet|sheet|document|doc|letter|proposal|review|poster|invoice|version|profile|plan|agenda|guide|menu|checklist|certificate|timeline|infographic|programme?|layout|format'
// What stands before it says whether the file itself is meant. "The table on one page", "2 slides on one page", "this one-page memo", "my single page
// app" and "more than one page" are no such wish.
const MAKE = 'make|create|write|draft|design|build|produce|generate|prepare|compile|put together|give|get|need|want|like|as|to|into|mach\\p{L}*|erstell\\p{L}*|schreib\\p{L}*|brauch\\p{L}*|als'
const THERE = 'not?|this|that|the|these|my|our|your|old', ONE = '(?:1|one|single|eine[rn]?)(?: einzigen)? (?:page|seite)(?![\\p{L}-])(?! of\\b)'
const NEVER = /(?<!\p{L})(?:never|not|kein\p{L}*|nicht)(?!\p{L})(?! (?:be )?(?:more|longer) than| exceed)|n['’]t(?! (?:be )?(?:more|longer) than| exceed)/iu
const PAGE = [
  // "make a clean 1-page review PDF", or as the first words "a one-pager about our plan".
  `(?<=^\\W*(?:(?:an?|ein\\p{L}*) )?(?:(?!(?:${THERE}) )[\\p{L}-]+ )?|(?<!\\p{L})(?:${MAKE}) (?:(?!(?:${THERE}|for|from|of|and|und) )[\\p{L}-]+ ){0,5})(?:(?:1|one|single)(?:[- ]pager\\b|[- ]page (?!(?:per|for|each|of|from|to|about|with|apps?|applications?|web\\p{L}*|sites?)\\b)(?:[\\p{L}-]+ ){0,3}?(?:${KIND})\\b)|einseitige[nrsm]? (?:[\\p{L}-]+ ){0,2}?(?:${KIND})\\b)`,
  // "keep it to one page", "a resume that fits on one page"
  `(?<=(?<!\\p{L})(?<!(?:1|one|single) )(?:it|this|everything|all(?: of (?:it|this|that))?|whole thing|alles|es|ganze|${KIND})(?: (?:that|which|must|should|has|have|needs?|to|can|fits?|stays?|be|is|all|please|down|neatly|nicely|just|only|exactly|printed|soll|muss))* (?:on|onto|in|into|to|auf) (?:a )?)${ONE}`,
  // "no more than one page", "make it one page", "one page max"
  `(?<=(?<!\\p{L})(?:(?:not?|n['’]t)(?: be)? (?:more|longer) than|(?:not|n['’]t) exceed|at most|max(?:imum|imal)?\\.?(?: of)?|höchstens|(?:make|keep) it|(?:it|${KIND}) (?:should|must|has to|needs to) (?:only )?be|(?:^\\W*|[,;(] ?|\\b(?:be|on|to|in|and|but) )(?:only|exactly|just)) (?:a )?)${ONE}`,
  '(?<![\\p{L}\\d.,-])(?:1|one|single|eine) (?:page|seite) (?:max(?:imum|imal)?|only|at most|höchstens)(?!\\p{L})',
].map((x) => new RegExp(x, 'iu'))
// "A one-page summary and a detailed report": which of the two files is meant, nobody can say.
const TWO = new RegExp(`(?<!\\p{L})(?:and|plus|und) (?:an?|the|another|ein\\p{L}*) (?:[\\p{L}-]+ ){0,4}?(?:${KIND})\\b`, 'iu')
const PART = /\b(?:add|insert|include|including|with|containing|has|having|plus|split|extract)\s+(?:(?:a|an|the|it|this)\s+)?(?:[\p{L}-]+\s+){0,2}$/iu
function single(ask, file) {
  const name = path.basename(String(file || '')).toLowerCase(), lines = String(ask || '').split(/\n|(?<=[.!?;])\s+/), own = lines.filter((l) => name && l.toLowerCase().includes(name))
  return (own.length ? own : lines).some((l) => { const m = PAGE.map((x) => x.exec(l)).find(Boolean); return !!m && !PART.test(l.slice(0, m.index)) && !/(?<!\p{L})(?:each|every|per|split|another|following|else|rest|jede[rnsm]?|pro|je|anderen|folgenden)(?!\p{L})/iu.test(l) && !NEVER.test(l.slice(0, m.index)) && !TWO.test(l.slice(m.index)) })
}
// When the request came. What was made after that is the work of this job. With "birthtimeMs": when the first request of this chat came.
function since(session, home = process.env.DSH_HOME, what = 'mtimeMs') {
  try { return fs.statSync(where(home, session))[what] } catch { return 0 }
}
// "Shall I make the file, or just show the numbers?" after a request that says it wants the file.
function answered(questions, wish) {
  let list = questions
  if (typeof list === 'string') try { list = JSON.parse(list) } catch {}
  if (!wish?.kinds?.length || !Array.isArray(list) || list.length !== 1) return ''
  const labels = (Array.isArray(list[0]?.options) ? list[0].options : []).map((o) => String(o?.label ?? o ?? '').trim())
  const go = labels.filter((l) => /^(?:yes\b.*|(?:please )?(?:create|make|generate|build|export|save|write|produce)\b.*\b(?:file|sheet|spread ?sheet|workbook|excel|word|document|pdf|slides?|presentation|deck|page|it)\b.*)$/i.test(l))
  // "Excel or CSV?" The request asked for a spreadsheet, and that is what opens for everybody.
  const pick = (re) => labels.find((l) => re.test(l))
  if (wish.kinds.includes('.xlsx') && labels.length >= 2 && labels.some((l) => /\b(?:excel|xlsx)\b/i.test(l)) && !labels.some((l) => /^(?:add|append|insert|put|merge|include|replace|overwrite)\b/i.test(l)) && labels.every((l) => /\b(?:excel|xlsx|csv|tsv|google sheets?|ods|text table|markdown)\b/i.test(l))) return pick(/\b(?:excel|xlsx)\b/i)
  // "Make a new one, or put it into the budget that is there?" The request named no other file.
  const into = labels.filter((l) => /^(?:add|append|insert|put|merge|include)\b/i.test(l)).length
  if (go.length === 1 && into && into + 1 === labels.length && !wish.files) return go[0]
  const not = labels.filter((l) => /^(?:no\b|not\b|just\b|only\b|show\b|display\b|skip\b|cancel\b|don.?t\b|keep\b|text\b|in (?:the )?chat\b)/i.test(l))
  return labels.length === 2 && go.length === 1 && not.length === 1 && /\b(?:creat|mak|generat|build|export|sav|writ|produc|want|like|need)/i.test(String(list[0].question ?? '') + ' ' + go[0]) ? go[0] : ''
}
// Questions that no person has to answer: their own question handed back, one single choice, or a menu of what could come next.
const plain = (s) => String(s || '').toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}_.]+/gu) || []
const NEXT = /\bwhat(?:['’]?s| is| do| would| should| can| shall)?\b.{0,30}\b(?:next|else)\b|\banything else\b|\b(?:how|what) (?:would|do) you (?:want|like) (?:me )?to (?:proceed|continue|do now)\b/i
// "Do you have any existing files or photos for it, or shall I create it from scratch?" The request orders a file and names none of the person's own. Nobody has to answer
// that before the work begins: what only the person has gets a marked place.
const HAVE = /\b(?:do|did) you (?:already |happen to )?have (?:any |some )?(?:[\w-]+ ){0,3}?(?:files?|photos?|pictures?|images?|data|measurements?|notes|materials?|drafts?|templates?)\b|\b(?:are|is) there (?:any |an )?existing\b/i, SCRATCH = /\bfrom scratch\b|\b(?:create|start|build|make|begin) (?:with )?(?:an? )?(?:[\w-]+ )?new\b/i
const OWN = /\b(?:attach\w*|enclosed|upload\w*|(?:my|our) (?:own )?(?:[\w-]+ )?(?:files?|photos?|pictures?|images?|data|measurements?|notes|drafts?|results|templates?)|(?:in|from) (?:the|this|my) folder)\b/i
function needless(questions, wish) {
  let list = questions
  if (typeof list === 'string') try { list = JSON.parse(list) } catch {}
  if (!Array.isArray(list) || !list.length || !wish?.ask) return ''
  const ask = ' ' + plain(wish.ask).join(' ') + ' '
  const why = list.map((q) => {
    const said = String(q?.question ?? q ?? ''), options = (Array.isArray(q?.options) ? q.options : []).map((o) => String(o?.label ?? o ?? '').trim()).filter(Boolean)
    if (options.length === 1 && !/^(?:other|type|enter|custom|something else)\b/i.test(options[0])) return `There is only one choice, "${options[0].slice(0, 120)}", so it is taken.`
    if (NEXT.test(said) && !/\b(?:ask me|let me (?:choose|pick|decide)|give me (?:options|choices)|suggest)\b/i.test(wish.ask)) return 'The request says what to do. Do what is still missing of it, or give the answer in words now if you have it.'
    if (wish.kinds?.length && !wish.files && options.length > 1 && HAVE.test(said) && options.some((o) => SCRATCH.test(o)) && !OWN.test(wish.ask)) return 'The request names no file of the person, so begin from scratch. Make the file now with what the request says. What only the person can have, such as a photo, gets a marked place, and a value that was not measured is called an assumption. Name both in the answer.'
    // "Which region missed its target?" stands in the request word for word. The person wants to know it.
    const words = plain(said), at = words.findIndex((w) => /^(?:which|what|who|whose|where|when|how|why)$/.test(w))
    if (at >= 0 && words.length - at >= 4 && ask.includes(' ' + words.slice(at, at + Math.max(4, Math.ceil((words.length - at) * 0.6))).join(' ') + ' ')) return 'This is the question of the person. They want the answer from you. Find it with the tools, in the files that the request names.'
    return ''
  })
  return why.every(Boolean) ? [...new Set(why)].join(' ') : ''
}
module.exports = { totals, save, hold, load, since, single, answered, needless }
