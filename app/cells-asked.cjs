'use strict'
// "do D4 to D15 please, i just need the results in there": the person wants cells of the attached workbook filled or changed (issue 408). People who
// write like that name neither the workbook nor a wish to have it saved, so the values came as a table in the chat and the workbook stayed as it was.
// Only for a request that comes with a workbook. Without one "D4" can be a seat.
const CELL = String.raw`\$?(?:[A-Z]{1,3}|[a-z])\$?[1-9]\d{0,6}\b`, NO_QUARTER = String.raw`(?![QqHh][1-4]\s*(?:to|-|–|through|and|,|vs\.?)\s*[QqHh][1-4]\b)`
const RANGE = String.raw`${NO_QUARTER}${CELL}\s*(?::|-|–|(?:down\s+)?to|through|until|till)\s*${CELL}`
const LIST = String.raw`${NO_QUARTER}${CELL}(?:\s*,\s*${CELL})*\s*(?:,|,?\s*and|&)\s*${CELL}`
const LETTER = String.raw`(?:[A-Z]{1,3}\b(?!['’])|[b-hj-z]\b|a(?=\s*(?:$|[.,;:!?)]|(?:and|to|is|has|should|must|in|on|by|with|but)\b)))`
const COLUMN = String.raw`[Cc]olumns?\s+${LETTER}(?:\s*(?:,|and|to|-|–|through|:)\s*${LETTER})*`
// "A4 paper" and "Q2" are no cells, as long as nobody calls them so.
const CALLED = String.raw`[Cc]ells?\s+${CELL}`, SINGLE = String.raw`(?![QH][1-4]\b|FY|[AB][3-5]\s+(?:page|paper|sheet|size|format))\$?[A-Z]{1,3}\$?[1-9]\d{0,6}\b`
const ROW = String.raw`[Rr]ows?\s+\d{1,6}\b(?:\s*(?:,|and|to|-|–|through)\s*\d{1,6}\b)*`
const MANY = String.raw`(?:(?:the\s+)?(?:(?:[a-z]+\s+)?cells?|range|rows?)\s+)?(?:${RANGE}|${LIST})`, PLACE = String.raw`(?<![\w$])(?:${MANY}|(?:the\s+)?${COLUMN}|(?:the\s+)?${CALLED}|${ROW}|${SINGLE})`
// "The OUTPUT sheet", "the first tab", "the sheet SH".
const SHEET = String.raw`(?<![\w$])(?:(?:(?:the|my|our|this|that)\s+)?(?:(?!(?:the|an?|and|or|of|new|own|this|that|my|our|with|in|on|to|from)\s)["“']?[\w&-]+["”']?\s+){1,3}(?:sheet|tab)\b|(?:the\s+)?(?:sheet|tab)\s+["“']?(?:[A-Z][\w-]*|\d+))`
// What people call the whole thing, or a part of it, without any letter of a column.
const THING = String.raw`(?:the|this|that|these|those|my|our|all|every|each|any|both)\s+(?:(?!(?:to|into|in|on|as|from|for|with|and|or|of|an?)\s)[\w'’-]+\s+){0,3}?(?:work ?books?|(?:spread ?)?sheets?|excel(?: files?)?|files?|lists?|tables?|tabs?|columns?|rows?|cells?|headers?|headings?|formulas?|duplicates?|doubles?|totals?|dates?|blanks?|gaps?)\b`

// An order stands at the beginning of a part of the sentence, or behind "can you", "please", "I want you to", "I have to". "I usually put it in D2",
// "she fills column E" and "what should I put in F3" are none.
const ORDERED = String.raw`(?<=(?:^|[.!?,;:(\n]|\s[-–>*]|\b(?:and|then|please|pls|plz|just|also|now|but|ok|okay|so|lol|hey|hi|hello|lets|let['’]s|(?:can|could|will|would)\s+(?:you|u|ya)(?:\s+(?:please|pls|also|just|maybe))*|(?:want|need|like|trying|have|help)(?:\s+(?:you|u|me))?\s+to|help\s+me))\s*)`
// Words up to the place, within one sentence. The dot of "3.75" ends none.
const WORDS = (n) => String.raw`(?:[^.!?;\n]|\.(?=\d)){0,${n}}?`
const re = (s, flags = '') => new RegExp(s, flags)
// "Write me a sentence about B2" and "write out the names in A2:A9" are texts.
const PUTS = String.raw`(?:put|place|enter|insert|paste|fill|type|write(?!\s+(?:out|down|(?:me\s+)?(?:an?|one|two|three|some|short)\s+(?!formula|sum|total|[\w-]+\s+(?:in|into)\b))))`, TAKES = String.raw`(?:copy|move|transfer|pull|bring|take|send|add(?!\s+up\b|[^.!?;\n]*\bfrom\b))`
// "Change", "fix" and the like leave no doubt. "Sort" and "remove" can also be a step on the way to an answer.
const HARD = String.raw`(?:fix|re-?do|finish|complete|update|correct|repair|change|edit|extend|apply|populate|set|number|switch|fill(?:\s+(?:in|out|up|down))?|highlight|colou?r|shade|format|swap|rename|clear|empty|blank|cent(?:er|re)|adjust|overwrite)`
const SOFT = String.raw`(?:sort|re-?order|re-?arrange|remove|delete|drop|replace|convert|round|clean(?:\s+up)?|merge|split|separate|trim|tidy(?:\s+up)?|de-?dup(?:e|licate))`
// "Show the margin in D2 to D9" is a place for it when nothing stands there yet, and a look at it otherwise.
const LOOKS = String.raw`(?:show|list|display|return|add|sum(?:\s+up)?|count|get|calculate|compute|work\s+out|figure\s+out|find|look\s+up|give\s+me|make|write|have|compare)`
const OBJECT = String.raw`(?:it|this|that|them|these|those|the\s+(?:rest|others?|same)|all|everything|every|each|anything)\b`
// "Put the numbers of column B into a chart" puts nothing into column B.
const ELSEWHERE = String.raw`(?!\s+(?:in|into|on|to|as|next)\s+(?:an?|order|one|to|the\s+chat|words|charts?|graphs?)\b)`

const RULES = {
  // "Put Yes or No in column E", "put in column C how many", "make the list without the doubles in A14 to E17", "add 5 to B2:B9".
  put: String.raw`${ORDERED}(?:${PUTS}\s+${WORDS(140)}\b(?:in|into|inside|to|on|onto|at|under|for)\s+(?:the\s+(?:\w+\s+){0,2}?(?:cells?|rows?|fields?|gaps?|blanks?)\s+(?:of|in)\s+)?${PLACE}${ELSEWHERE}|${TAKES}\s+${WORDS(140)}\b(?:to|into|onto)\s+${PLACE}|fill\s+(?:(?:in|out|up)\s+)?${PLACE}|make\s+${WORDS(90)}\b(?:in|into)\s+${MANY})`,
  // "Put them on the Output sheet", "copy everything from the INPUT sheet to the OUTPUT sheet".
  onto: String.raw`${ORDERED}(?:${PUTS}|${TAKES})\s+${WORDS(140)}\b(?:to|on|onto|into|in)\s+${SHEET}`,
  // "Do D4 to D15", "do that for G4 to G8", "the same for column F".
  again: String.raw`${ORDERED}(?:do|redo|repeat)\s+(?:(?:it|that|this|so|the\s+(?:same|rest))\s+)?(?:(?:for|in|on|to|down|with)\s+)*${PLACE}|\bsame\s+(?:thing\s+)?(?:for|in|with)\s+${PLACE}`,
  // "Fix F2 to F17", "change the formula in column D", "make H2 to S28 light green".
  change: String.raw`${ORDERED}(?:${HARD}\s+${WORDS(70)}${PLACE}|make\s+${OBJECT}\s+(?:\w+\s+)?(?:in|of)\s+${PLACE}|give\s+(?:every|each|all)\b${WORDS(40)}${PLACE}|(?:make|turn)\s+${PLACE}(?![^.!?;\n]*\binto\s+(?:an?\s+)?(?:[\w-]+\s+){0,2}?(?:charts?|graphs?|plots?|diagrams?|pictures?|images?|pdf|tables?|lists?|texts?|sentences?)\b))`,
  // "If the amount is over 100 write yes in column D".
  ifSo: String.raw`(?:^|[.,;:(]\s*)(?:[Ii]f|[Ww]hen|[Ww]henever|[Ww]here|[Ww]herever)\s+${WORDS(100)}(?<!\b(?:i|you|u|we|they|he|she|to|I)\s)\b${PUTS}\s+${WORDS(60)}\b(?:in|into)\s+${PLACE}`,
}
// "Sort column A by how often each thing comes up". With "and tell me the top three" it is a step on the way there.
const SOFTLY = String.raw`${ORDERED}${SOFT}\s+${WORDS(70)}(?:${PLACE}|${SHEET})`
// "Can you fix that cell", "swap all of them", "just fill in the rates", "take everything out that isnt a number": the place stands in another sentence.
const THERE = String.raw`${ORDERED}(?:add\s+${OBJECT}(?!\s+(?:all\s+)?(?:up|together)\b)|(?:fix|correct|swap|switch|replace|finish|complete|fill(?:\s+(?:in|out|up))?|update|change|re-?do)\s+(?:${OBJECT}|(?:the|that|this|these|those|my)\s)|(?:empty|clear|blank\s+out|strip|remove|delete|take|pull|get|throw|cut|split|convert|round|move|join|combine|translate)\s+(?:${OBJECT}|(?:the|all)\s+\w+)|(?:put|fill|write|enter)\s+(?:${OBJECT}|the\s+(?:\w+\s+){1,2}?)\s*(?:in|there|up|down)\b(?:\s+there\b)?(?=\s*(?:$|[.,;:!?)]|and\b|as\b))|make\s+(?:the|all|those|these)\s+(?:\w+\s+){0,2}(?:cells?|rows?|columns?)\b)`
// "Everything else stays the same" and "dont touch any other column": then something is changed.
const REST = /\b(?:(?:the\s+)?(?:others?|rest)|everything\s+else|all\s+(?:the\s+)?others?)\b[^.!?\n]{0,30}\b(?:stays?|remains?|(?:how|as|where)\s+(?:it|they)\s+(?:is|are))\b|\b(?:leave|keep)\s+(?:the\s+(?:rest|others?)|everything\s+else|how)\b|\b(?:do\s+not|don['’]?t)\s+(?:touch|change|edit|move)\s+(?:any\s?(?:thing\s+(?:else|other)|\s*other)|the\s+(?:rest|others?)|how)\b/i
const NEEDS = String.raw`(?:[Ii]|[Ww]e)(?:\s+(?:(?:only|just|really|now|also)\s+)*(?:need|want|would\s+like)|['’]?d\s+like)\b(?!\s+(?:(?:some|any|an?|your|more)\s+)?(?:help|advice|explanations?|ideas?|hints?|tips?)\b)`
// "D should be B divided by the total": a letter alone is a column only there.
const BARE = String.raw`(?<![\w'’])[B-HJ-Z](?=\s+(?:should|must|has\s+to|needs\s+to)\b)`
// "Column D should depend on C", "B13 should add up column B", "it goes in A1 to D6".
const SHOULD = String.raw`(?:^|[.,;:(\n]|\b(?:and|but|so|then|(?:formula|values?|numbers?|cells?|results?|totals?)\s+in))\s*${PLACE}(?:\s+(?:on|in)\s+${SHEET})?\s+(?:(?:also|only|always|just)\s+)*(?:should|must|has\s+to|have\s+to|needs?\s+to|ought\s+to)\b|(?:^|[.,;:(\n]|\b(?:and|so|then))\s*(?:${MANY}\s*=\s*\S|${BARE})|\b${NEEDS}\s+${PLACE}\s+to\b|\b(?:it|this|that|they|the\s+(?:results?|answers?|values?|list|numbers?))\s+(?:goes?|belongs?|should\s+(?:go|be|stand)|(?:has|have)\s+to\s+(?:go|be))\s+(?:in|into|to)\s+${PLACE}`
// "In column B i want a 1 when it shows up the first time", "for column D: if the country isnt US, take C".
const FIRST = String.raw`(?:^|[.!?,;:(\n]|\band)\s*(?:(?:so|then|now|and)\s+)*(?:in|for)\s+(${PLACE})(?:\s+(?:of|on|in)\s+(?:${SHEET}|[A-Z]\w*))?(?:\s*:|\s+(?:take|use|write|put|if)\b|${WORDS(50)}\b${NEEDS}(?!\s+(?:to\s+(?:know|see|find|check|understand|look|compare|ask)|your|advice|help)\b))`
// "I need the commission rate in A2 and A3": that is where it goes, if nothing stands there yet. "I need the average of the values in B2 to B9" reads them.
const LAST = String.raw`(?:\b${NEEDS}|${ORDERED}${LOOKS})${WORDS(160)}\b(?:in|into|for|at)\s+(${PLACE})`
// "D2 to D27, values only": a range that stands alone.
const ALONE = String.raw`(?:^|[.!?,;:(\n])\s*(?:(?:and|so|its|it['’]s|thats|that['’]s|from)\s+)?(?:(?:in|for)\s+)?(${MANY})\s*(?=$|[.,;:)!\n])`
// "Sort this sheet by date", "remove the empty rows", "add a column with the margin".
const WHOLE = String.raw`${ORDERED}(?!(?:delete|remove|drop|rename|replace|overwrite|merge|convert|swap|move)\s[^.!?;\n]{0,40}\bfiles?\b|\w+\s[^.!?;\n]{0,30}\bfiles\b)(?:(?:${HARD}|${SOFT})\s+${THING}|(?:add|insert|append)\s+(?:(?:an?|another|one|two|three|\d+|new|extra|the|some)\s+)+(?:[\w%-]+\s+){0,3}?(?:columns?|rows?|tabs?|sheets?|totals?)\b|make\s+${THING}\s+(?:\w+\s+){0,2}?(?:bold|italic|bigger|smaller|larger|wider|narrower|cent(?:er|re)d|yellow|green|red|blue|orange|gr[ae]y|black|white)\b)`

// How the cells are to be filled: "values only", "plain numbers in the cells are fine", "no formulas".
const FORM = /\b(?:values?|numbers?|results?|text|figures?)\s+only\b|\b(?:just|only|plain|fixed)\s+(?:the\s+|plain\s+)?(?:values?|numbers?|results?|text|figures?|words)\b(?!\s+(?:of|from|for)\b)|\b(?:values?|numbers?|text)\b[^.!?,;\n]{0,20}\b(?:is|are)\s+(?:ok(?:ay)?|fine|enough|good)\b|\b(?:no|without(?:\s+any)?|(?:not|n['’]?t|dont)\s+(?:need|want|use)(?:\s+(?:the|a|any))?)\s+(?:formulas?|macros?|vba|decimals)\b|\bas\s+(?:an?\s+)?(?:plain\s+|fixed\s+)?(?:numbers?|values?|text)\b|\bformulas?\s+(?:is|are)\s+(?:ok(?:ay)?|fine)\b/i
// A question, or something to be told: nothing is to be changed for it.
const ASKS = /^\W*(?:(?:and|so|ok|okay|hi|hey|hello|also|but|then)\W+)*(?:how|what|whats|where|wheres|why|whys|which|who|when|whose|(?:can|could|should|may|must|do|did|shall) (?:i|we)|does|did|is|isnt|are|arent|was|were|has|have (?:i|we|you)|do you|any idea)\b/i
// "Column D should be empty, is it?"
const TAIL = /[,;:]\s*(?:is|are|isnt|isn['’]t|does|do|did|has|have|was|were|right|correct|or)\b[^,;]*\?\W*$/i
const TELLS = /\b(?:tell|show|give|send|let)\s+(?:me|us)\b|\b(?:summari[sz]e|explain|describe)\b|\bhow\s+(?:many|much)\b|\b(?:what|which|who)(?:['’]?s|\s+(?:is|are|was|were|has|have|does|do|did|of|ones?|rows?|cells?|months?|names?|customers?|products?))\b|\b(?:check|verify|see|find\s+out|look)\s+(?:if|whether|which|that|for|at)\b/i
// The workbook is to stay as it is, or the answer is wanted here.
const KEEPS = /\b(?:do\s+not|don['’]?t|without|never|no\s+need\s+to|nothing\s+to)\s+(?:(?:actually|really|yet|have\s+to|need\s+to)\s+)?(?:chang|edit|touch|modif|alter|sav|updat|writ|overwrit)\w*\s+(?:to\s+|in\s+|into\s+)?(?:anything|it|(?:the|my|our|this)\s+(?:\w+\s+){0,2}?(?:file|work\s?book|(?:spread\s?)?sheet|excel|original|table))\b(?!\s+(?:else|other|looks?))|\b(?:just|only)\s+(?:tell|show|answer|list|explain)\b|\bin\s+(?:the|this)\s+chat\b|\banswer\s+(?:here|only)\b/i
// "Write me a macro that fills column D": something to copy.
const CODE = re(String.raw`${ORDERED}(?:write|make|give|send|create|build)\s+(?:(?:me|us)\s+)?(?:an?|the|some)\s+(?:[\w-]+\s+){0,2}?(?:macros?|vba|scripts?|code|program|function|quer(?:y|ies))\b`, 'i')
// What is worked out from the cells that are named behind it.
const AMOUNT = /^\W*(?:to\s+\w+\s+)?(?:(?:the|an?|all|only|just)\s+)*(?:(?:sum|total|average|mean|median|max|min|highest|lowest|biggest|smallest|largest|count|number)\w*|names?|list|difference)\b/i
// What a formula says is no wish: "right now i have SUMIF($I$4:$I$10,...)".
const FORMULA = /[=@+]{0,2}\b[A-Z][A-Z0-9.]+\((?:[^()]|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))*\)|(?<![\w)])=\s*\$?[A-Z]{1,3}\$?\d+[^\s,;]*/g

// A page in A4 and a place in the cloud are no cells.
const PAPER = /\b(?:(?:in|on|to|as|for)\s+)?(?:an?\s+)?A[3-5]\b(?=\s+(?:page|paper|size|format|sheet of))|(?<=\b(?:page|paper|letter|flyer|poster|print\w*|pdf)\b[^.!?\n]{0,20}?)\b(?:in|on|to|as|for)\s+A[3-5]\b|\b(?:to|into|from|on|in)\s+(?:(?:an?|the|our|my)\s+)?S3\b(?=\s+bucket)|(?<=\b(?:files?|folders?|upload\w*|back\s?ups?)\b[^.!?\n]{0,40}?)\b(?:to|into|from|on)\s+S3\b/g
const rules = Object.values(RULES).map((s) => re(s)), soft = re(SOFTLY), there = re(THERE), should = re(SHOULD), whole = re(WHOLE), first = re(FIRST, 'g'), last = re(LAST, 'g'), alone = re(ALONE, 'g')
const SPOT = re(`${RANGE}|${LIST}|${COLUMN}|${CALLED}|${ROW}|${BARE}|${SINGLE}`), NAMED = re(`${SPOT.source}|${SHEET}`), BESIDE = re(`${RANGE}|${COLUMN}|${CALLED}`)
const sentences = (s) => s.split(/(?<=[.!?])\s+|\n+/).filter((x) => /\w/.test(x)).map((x) => x.replace(/^(\W*)([A-Z][a-z]+|I)\b(?!\s*\d)/, (_, a, b) => a + b.toLowerCase()))
/**
 * Whether the request wants the workbook beside it filled or changed.
 * open: says of a place such as "K2 to K5" whether it is free (true) or holds typed values (false). Undefined where nobody knows.
 * only: the workbook is all that the request can mean, so "sort this list" needs no letter of a column.
 */
function asked(ask, { open = () => undefined, only = false } = {}) {
  const raw = String(ask || '').slice(0, 12000).replace(/[^\S\n]+/g, ' ')
  if (KEEPS.test(raw) || CODE.test(raw)) return false
  let text = raw.replace(FORMULA, ' that ').replace(PAPER, ' there ').replace(/\b(?:do not|don['’]?t|never)\b[^.,;!?\n)]*|\b(?:without|instead of|rather than)(?:\s+[^\s.,;!?)]+){1,2}/gi, ' ')
  // "Move the names from column b to d2": a small letter is a cell beside another place.
  if (BESIDE.test(text)) text = text.replace(/(?<![\w.$])[b-z][1-9]\d{0,2}\b(?![.\w])/g, (x) => x.toUpperCase())
  const all = sentences(text), tells = TELLS.test(text), form = FORM.test(raw), named = NAMED.test(text)
  if (!named && !only) return false
  const free = (s, rule) => [...s.matchAll(rule)].some((m) => open(m[1], raw) ?? form)
  let questions = 0
  for (const s of all) {
    // "How do I ...?" is a question. "Whats wrong with it, and can you fix F2 to F5" is one as well, with an order behind it.
    const asks = ASKS.test(s), said = asks ? /\b(?:and|also)\s+(?:then\s+)?(?=(?:please|pls|can|could|put|fill|fix|write|do)\b)(?!(?:can|could|do) (?:i|we)\b|do you\b)[^]*$/i.exec(s)?.[0] : s
    if (asks || TAIL.test(s)) questions++
    if (!said) continue
    if (named && (rules.some((r) => r.test(said)) || (there.test(said) && !(tells && /\b(?:remove|delete|strip|take|pull|get|throw|cut|split|convert|round|move|join|combine|translate)\b/i.test(said))) || (!tells && soft.test(said)))) return true
    if (only && !tells && whole.test(said)) return true
    if (!asks && free(said, last)) return true
  }
  // A question beside these: "Column D should add up to 100, does it?" wants to hear it.
  if (!named || (questions && !form)) return false
  if (REST.test(raw)) return true
  if (!tells && all.some((s) => should.test(s))) return true
  if ((!tells || form) && all.some((s) => [...s.matchAll(first)].some((m) => form || !AMOUNT.test(s.slice(m.index + m[0].length)) || open(m[1], raw) !== false))) return true
  return (!tells || form) && all.some((s) => free(s, alone))
}
/** Says of a place in this workbook whether it is free, so that a result can go there, or holds what somebody typed: "K2 to K5", "column D". */
function reader(file) {
  let sheets
  return (place, ask) => {
    try {
      const { statSync } = require('node:fs')
      sheets ??= file && statSync(file).size < 3e6 ? require('./defects.cjs').grids(file) : []
      const said = String(ask).toLowerCase(), by = sheets.filter((x) => x.name.length > 1 && said.includes(x.name.toLowerCase())), seen = (by.length ? by : sheets.slice(0, 1)).map(({ rows }) => free(rows, place))
      return seen.length && seen.every((x) => x === seen[0]) ? seen[0] : undefined
    } catch {}
  }
}
function free(rows, place) {
  const number = (s) => [...s.toUpperCase()].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0), column = /column/i.test(place)
  const at = [...place.replace(/\b(?:columns?|cells?|range|rows?|to|down|through|until|till|and|the)\b/gi, ' ').matchAll(/\$?([A-Z]{1,3})\$?(\d{1,7})?\b/gi)].map((m) => [number(m[1]), m[2] ? +m[2] : 0]), across = /:|-|–|\b(?:to|through|until|till)\b/.test(place)
  if (!at.length) {
    const lines = [...place.matchAll(/\d+/g)].map((m) => +m[0]), rowsOf = (r) => rows.get(r)?.size || 0, widest = Math.max(0, ...[...rows.values()].map((r) => r.size))
    return lines.length ? lines.every((r) => rowsOf(r) * 2 <= widest) : undefined
  }
  const list = across ? [[at[0], at.at(-1)]] : at.map((x) => [x, x]), filled = [...rows].filter(([, r]) => r.size).map(([r]) => r), top = Math.min(...filled)
  let all = 0, typed = 0
  for (const [[a, r], [b, q]] of list) for (let c = Math.min(a, b); c <= Math.min(Math.max(a, b), 200); c++) {
    // The heading of a column is no value in it.
    const wanted = column ? filled.filter((n) => n > top) : filled.filter((n) => n >= Math.min(r, q) && n <= Math.max(r, q))
    all += column ? wanted.length : Math.abs(q - r) + 1
    for (const n of wanted) { const o = rows.get(n).get(c); if (o && !o.f && o.v) typed++ }
  }
  return typed * 2 <= all
}
module.exports = { asked, reader }
