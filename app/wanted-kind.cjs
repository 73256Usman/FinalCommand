'use strict'
// "Make me a budget spreadsheet" wants a file that opens in Excel, not a table in the chat.
// People rarely give such a file a name, so the kind of file is read from the request.
const fs = require('node:fs')
const path = require('node:path')
const MAKE = /\b(?:make|makes|create|creates|build|generate|prepare|produce|draft|write|design|put|turn|convert|export|save|store|set up|need|want|give me|get me|transform|do|deliver|submit|provide|return|compile|assemble|writing|creating|preparing|(?:should|must|will|has to|needs to) be)\b/i
// The word for the file has to be the thing itself: "a spreadsheet with ...", never "a spreadsheet formula".
const END = String.raw`(?=\s*(?:$|[.,;:!?()\n]|(?:with|without|but|no|within|under|over|per|across|between|ready|titled|entitled|addressed|detailing|describing|outlining|covering|highlighting|documenting|presenting|reconciling|analy[sz]ing|recommending|identifying|breaking|walking|telling|tracking|for|from|that|which|about|of|on|to|in|into|and|or|where|so|using|please|pls|plz|i|we|containing|listing|showing|called|named|by|at|as|including|it|if|then|based|out|comparing|summari[sz]ing|explaining)\b))`
// "A short word report" is a Word file. "A 300 word report" and "a one word summary" are about the length.
const PAPER = String.raw`(?<!(?:\b(?:\d[\d.,]*k?(?:ish)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)(?:teen|ty)|twenty|forty|hundred|thousand|couple|few|single|double|multi|half|per|by|max(?:imum)?|key|cross|last|swear|english)|letter)[\s-]+)(?:(?:ms|microsoft) )?word (?:(?:cover )?letter|report|r[eé]sum[eé]|cv|memo|summary|brief|proposal|plan|outline|notes?)`
const WORKED = 'clean|tidy|summari[sz]e|group|categori[sz]e|break down|split|merge|combine|consolidate|reconcile|total|count|copy|move|change|format|reformat|structure|transfer|extract|pull|gather|import|load|analy[sz]e|rework|re-?organi[sz]e|re-?arrange|filter|rank|dedupe|deduplicate|join|map|log|enter|fill'
// "A one to two page PDF report", "a 2 or 3 slide deck" and "an easy to read Excel sheet": a length or a quality, and "to" leads to nothing else there.
const COUNTED = String.raw`(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty)`
const SPAN = String.raw`${COUNTED}(?:\s*[-–]\s*|\s+(?:to|or)\s+)${COUNTED}(?:\s+|-)`
const READY = String.raw`(?:easy|easier|ready|simple|quick)[ -]to[ -]\p{L}+,?\s+`
const KINDS = [
  { name: 'an Excel file', ext: ['.xlsx', '.xlsm'], words: String.raw`(?:excel|xlsx)(?: (?:(?:comparison|summary|budget|expense|cost|price|pricing|sales|data|tracking|planning|calculation|inventory|project|financial|finance|revenue|profit|margin|valuation|cash ?flow|break-?even|forecast(?:ing)?|marketing|staffing|capacity|scenario|operating|business|loan|investment) ){0,3}(?:file|list|overview|tracker|planner|calculator|dashboard|model|template|schedule|report|register|log|ledger|budget|forecast|roster|calendar|sheet|spread ?sheet|workbook|table|document))?|spr[ea]+d[ -]?sh?[ea]+ts?|workbook|(?:budget(?:ing)?|expenses?|cash ?flow|savings) (?:sheet|template|work ?sheet)`, how: 'doc_analytics with build_spreadsheet, or run_python' },
  { name: 'a Word file', ext: ['.docx'], words: String.raw`(?:(?:ms|microsoft) )?word(?: (?:file|document|doc|format))?|${PAPER}|docx(?: file)?`, how: 'doc_analytics with convert_doc from a .md file, or run_python', only: /\b(?:word (?:file|document|doc|(?:cover )?letter|report|r[eé]sum|cv|memo|summary|brief|proposal|plan|outline|note)|docx\b|(?:in|into|to|as|for) (?:(?:ms|microsoft) )?word\b)/i },
  { name: 'a PDF file', ext: ['.pdf'], words: String.raw`pdf(?: (?!files|tools?|readers?|viewers?|editors?|converters?|mergers?)[\p{L}-]+)?`, how: 'doc_analytics with convert_doc from a .md or .html file, or run_python with fpdf (from fpdf import FPDF), never by writing the bytes of a PDF yourself' },
  { name: 'a PowerPoint file', ext: ['.pptx'], words: String.raw`(?:power ?point|pptx)(?: (?:file|presentation|slides|deck))?|presentation(?: (?:slide )?deck)?|(?:slide|pitch|investor|sales|board|executive|strategy|kick-?off) deck|slide ?(?:deck|show)|slides`, how: 'doc_analytics with build_slides, or run_python' },
  { name: 'a CSV file', ext: ['.csv'], words: String.raw`csv(?: (?:file|table|list))?`, how: 'run_python' },
  { name: 'a web page', ext: ['.html', '.htm'], words: String.raw`(?:web ?page|web ?site|landing page|home ?page|html (?:page|file))`, how: 'write' },
].map((k) => ({
  ...k,
  // "a budget spreadsheet", "as a Word file", "into slides", "in excel". Words such as "of the" between them mean something else.
  find: new RegExp(String.raw`(?:(?:\b(?:a|an|another|new|one|me|some)\s+|\b(?=${SPAN}(?:page|slide)s?\b))(?:to[ -]do\s+|${SPAN}|${READY}|(?!(?:of|from|in|for|with|about|the|this|that|these|my|our|your|his|her|their|to|on|and|or|how|what)\b)[\p{L}\d'’-]+,?\s+){0,6}|\b(?:as|into|to|in(?!\s+(?:this|that|these|those|the|my|our|your)\b))\s+(?:(?:a|an|one)\s+)?(?:[\p{L}\d-]+\s+)?)(?:${k.words})` + END, 'iu'),
  // "Clean bank.csv into a real monthly budget spreadsheet", "summarize my expenses in Excel". Without "a" it has to be somebody's own thing: "summarize the news in Excel" asks about the program.
  into: new RegExp(String.raw`^(?:(?:please|pls|can you|could you|now|and|then|hi|hey|hello)[, ]+)*(?:compare|list|put|show|track|plan|calculate|work out|sort|collect|sum up|add up|organi[sz]e|lay out|write down|set out|record|${WORKED})\b(?:[^?]*?\b(?:in|into|as|on|to) (?:an?|one|a new) (?:[\p{L}-]+ ){0,4}?|\s+(?:up\s+)?(?:(?:all|both|each|every one) (?:of )?)?(?:my|our|this|these|those|\S+\.(?:csv|tsv|txt|json|jsonl|log|md|xml|pdf|docx|html?))\b[^?]*?\b(?:in|into|as|to) )(?:${k.words})` + END, 'iu'),
  // In a list of what has to be handed in: "- A memo to the CFO (.docx)".
  due: new RegExp(String.raw`(?:\(?\s*\.(?:${k.ext.map((x) => x.slice(1)).join('|')})\b|(?<![\p{L}\d])(?:${k.words})${END})`, 'iu'),
  first: new RegExp(String.raw`^\s*(?:(?:hi|hey|hello|please|pls|plz)[,!]?\s+)*(?:(?!(?:the|my|our|your|his|her|their|in|on|from|for|with|of|to|about)\b)[\p{L}\d'’/-]+\s+){0,3}?(?:${k.words})` + END, 'iu'),
}))
const DESIGNED = /\b(?:a|an|another|new|one|me|my|us)\s+(?:[\p{L}\d'’-]+,?\s+){0,6}?(?:to[ -]?do(?:s| list)?|(?:check|shopping|grocery|wish|reading|packing|guest|task)[ -]?lists?|lists?|planner|calendar|schedule|timetable|tracker|timer|stop ?watch|countdown|clock|calculator|quiz|game|menu|invitation|invite|flyer|card|dashboard|form|gallery|portfolio|cv|resume|profile|board|notes? app|app)\b/iu
const STYLED = /\b(?:themed?|dark mode|light mode|colou?rs?|colou?red|design(?:ed)?|styled?|styling|animated|animations?|gradient|neon|glow\w*|minimalist|aesthetic|clickable|interactive|buttons?|tick (?:off|boxes)|check ?box(?:es)?|(?:black|white|blue|red|green|yellow|orange|purple|pink|gr[ae]y|brown|gold|silver)(?: (?:and|&|on|n) |[-/ ]+)(?:black|white|blue|red|green|yellow|orange|purple|pink|gr[ae]y|brown|gold|silver))\b/i
const ELSEWHERE = /\b(?:excel|xlsx|spr[ea]+d[ -]?sh?[ea]+ts?|word|docx?|pdf|power ?point|slides?|csv|markdown|python|java|react|flutter|android|ios|swift|kotlin|rust|c\+\+|c#|powershell|bash|image|picture|photo|poem|story|names?|ideas?|in (?:the|this) chat|existing|change|edit|update)\b/i
const OTHER = /\b(?:open|read|check|look|fix|repair|summari[sz]e|explain|delete|send|change|update|tell|find|remove|rename|move|compare|print|broken|wrong|problem|error|attached|this|that|my last|review|proofread|translate)\b/i
const SAYS = /\b(?:is|are|was|were|am|has|have|had|does|do|did|can|could|will|would|won['’]?t|isn['’]?t|doesn['’]?t|didn['’]?t|can['’]?t|not|never|keeps?|shows?|says|got|gets?|gives?|crash\w*|loads?|lost|missing|corrupt\w*|stuck|shortcuts?|tips|tricks|tutorials?|basics|lessons?|courses?|meaning|versus|vs|or)\b/i
const CODE = /\b(?:script|code|function|macro|formula|component|scraper|parser|class|query|regex)\b/i
// The building code, a zip code, a class schedule and the script of a film are no program.
const PLAINLY = /\b(?:(?:building|fire|electrical|plumbing|energy|housing|zoning|safety|health|tax|labou?r|penal|criminal|civil|dress|ethics|zip|postal|post|area|country|city|access|door|qr|promo|discount|coupon|voucher|product|item|colou?r|currency|billing|cpt|icd|ada|ibc|nec|osha)(?: [\p{L}-]+)? code|code (?:of (?:conduct|ethics|practice)|violations?|compliance|requirements?|officials?|inspections?)|class (?:schedules?|lists?|rosters?|timetables?|trips?|photos?|notes|sizes?|averages?|grades?|registers?|reunions?)|(?:yoga|dance|fitness|cooking|art|music|school|first|second|third|business|economy|asset) class|(?:community|social|corporate|charity|church) function|(?:movie|film|video|phone|call|sales|podcast|radio|theat(?:er|re)|speech|wedding) script)\b/giu
const PROGRAM = /\b(?:generator|converter|scanner|reader|checker|picker|validator|lookup|app|tool|program|python|java(?:script)?)\b/i
// "Without macros" and "formula-free" say what is not in the file. They are no code and no refusal.
const LEFTOUT = /\b(?:(?:and|but|with|has|have|having) )?(?:no|without(?: any)?|not any|free of) (?:(?:vba|hidden|complex) )*(?:macros?|vba|formulas?|code|scripts?|functions?|class(?:es)?|quer(?:y|ies))\b|\b(?:macro|formula|code|script)[- ]free\b/gi
// The script of a film or a speech is a text.
const SPOKEN = /\b(?:shooting|screenplay|scenes?|voice[- ]?overs?|narrat\w+|dialogues?|actors?|storyboards?|film(?:ing|maker)?|movie|commercial|episode|podcast|speech|presenter|on camera|b-roll)\b/i, COMPUTED = /\b(?:python|powershell|bash|java\w*|code|coding|api|automat\w+|download\w*|convert\w*|pars\w+|scrap\w+)\b/i
// What stands before the file decides whether it is wanted: "do not make a spreadsheet". What stands after it is only about its content: "a report on why costs rose".
const ASKS = /\b(?:how (?:do|can|could|would|should|to)|what (?:is|are|would)|why|explain|should i|is it possible|is there (?:a|any) way|can i (?:make|create|turn|convert|export|save))\b/i, REFUSES = /\b(?:do not|don['’]?t|dont|never|without|no need|instead of|rather than)\b/i
const GIVES = /\b(?:do|did|would|will) you (?:need|want|like|have|expect)\b|\b(?:i|we|they|he|she|who|which|that)(?:['’](?:ll|ve|d)| will| can| must| should| have to| have| had| would| am going to| are going to)? (?:provide|submit|deliver|return|send|compile|give|get|make|create|prepare|write)\b(?! me| us)/i
const NEXT = /(?:[,;:]|\b(?:and|but|then|instead))\s+(?:(?:please|then|just|instead|and|also|rather|only)\s+)*(?=(?:make|create|build|generate|prepare|produce|draft|write|put|turn|convert|export|save|deliver|submit|provide|return|compile)\b)/gi
// "Turn a csv into json": what stands before "into" is there already. Only what stands behind it can be wanted.
const SOURCE = /(?<=\b(?:turn|convert|transform)(?:s|ing)?\s+)(?:(?!(?:in|into|to|as|onto|and|or|then)\s)\S*[^\s,;:.!?]\s+){1,10}?(?=(?:in)?to\s)/gi
const unsourced = (line) => line.replace(SOURCE, (it) => (KINDS.some((k) => k.find.test(it)) ? 'it ' : it))
// "A small program in solution.py that should make a csv" and "finish export.py so that it saves a csv": the code is wanted, and the file is what it makes
// later. Without the name of a code file a program is code only where it works on data, or turns something into the file: "a training program that takes
// 6 weeks", "use the app to make a csv" and "I have a program that makes a csv" are none.
const CODED = String.raw`[\w-]+\.(?:py|[cm]?js|tsx?|jsx|java|cs|cpp|c|go|rs|rb|php|ps1|sh|bat)`
const SOFTWARE = String.raw`(?<!\b(?:use|using|with|run|open|have|has|got)\s+)\ban?\s+(?:[\p{L}-]+\s+){0,3}?(?:program|tool|app|converter)`
const THAT = String.raw`that|which|so(?:\s+that)?\s+it`, MAY = String.raw`\s+(?:(?:should|must|can|will|has to|needs to)\s+)?`, TURNS = '(?:turn|convert|transform)s?', WORKS = '(?:read|take|parse|load|save|write|make|create|export|generate|produce)s?'
const DATA = String.raw`(?:json|csv|tsv|pdf|xml|ya?ml|html|markdown|sql|xlsx|docx|excel|spread ?sheets?|workbooks?|files?|data)\b`
const CODING = new RegExp(String.raw`(?:${SOFTWARE}\s+(?:in|called|named)\s+${CODED},?\s+(?:${THAT}|to)|\b(?:write|finish|complete|implement|code|build|create|make|fix|repair|extend|change|update)\s+(?:[\p{L}-]+\s+){0,5}?${CODED},?\s+(?:${THAT}))${MAY}(?:${TURNS}|${WORKS})\b[^,;:]*$|${SOFTWARE},?\s+(?:${THAT}|to)${MAY}(?:${WORKS}\s+(?:$|(?:[^\s,;:]+\s+){0,3}?${DATA}[^,;:]*$)|${TURNS}\s+(?:(?!(?:in|into|to|as)\s)[^\s,;:]+\s+){1,6}(?:(?:in)?to\s+)?$)`, 'iu')
function meant(before, line) {
  const own = /^\W*(?:(?:hi|hey|ok|so|and|but|please|pls|can you|could you)\W+)*(?:how|what|why|should|explain|tell me|describe|show me)\b/i.test(line) ? 0 : lastOf(NEXT, before)
  const head = own > 0 ? before.slice(own) : before
  // "A program that takes a month as a pdf": what it takes is the month.
  const work = head + (/^(?:[^\s,;:]+\s+){1,8}?(?=as\s)/i.exec(line.slice(before.length))?.[0] || '')
  return !ASKS.test(head) && !REFUSES.test(head) && !GIVES.test(head) && !CODE.test(head) && !CODING.test(work) && !/\b(?:not|nor|no|neither|except|besides)\s+(?:(?:to|as|in|into|with|need|want)\s+)*(?:an?\s+)?$/i.test(head) && !/\b(?:ideas?|tips|examples?|names?|titles?|topics?|advice|suggestions?|outlines?|questions?|feedback)\s+(?:for|on|about|to)\s+(?:an?\s+)?$/i.test(head)
}
// "an excel to csv script" is a program.
const TOOL = /^(?:\s+(?!(?:with|without|that|which|explaining|including|containing|where)\b)[\p{L}\d-]+){0,4}\s+(?:script|code|function|macro|formula|component|scraper|parser|class|query|regex)\b/iu
// "Deliverables:", and the list below it, or "Output format: Excel (.xlsx)".
const DUE = /^\W*(?:(?:the|your|final|expected|required|requested|main|key) )*(?:deliverables?|outputs?|(?:output |file )?format|submission|end products?|files? to (?:deliver|submit|create|hand in))(?:\(s\))?(?: (?:required|expected|requested|formats?|files?))*\W*?(?::|[-–]\s|$)|^[^:.]{0,60}\b(?:deliver|submit|hand in|turn in|produce|create|provide|send me)(?: (?:the following|these|this|by \w+))?(?: files?)?\s*:/i
const NOT = /\b(?:how (?:do|can|could|would|should|to)|do not|don['’]?t|dont|never|without|no need|what (?:is|are|would)|why|explain|should i|instead of)\b/i
// "Build both forecast.xlsx and note.pdf from inputs.csv": the word that stands closest before a name says whether it is made or used.
const NEW = /\b(?:build|create|generate|produce|make|making|prepare|(?:save|export|convert|turn|write|put)\b[^!?\n]*?\b(?:as|to|into)|called|named)\b/gi, USED = /\b(?:from|in|inside|of|with|using|based on|open|read|update|edit|change|fix|check|convert|compare|the|my|our|this|that|existing|attached)\b/gi
// "spreedshheet", "excell", "powerpiont": the few words that name a kind of file, with letters doubled or swapped, in their normal spelling.
const bare = (w) => (w.length > 9 ? w.replace(/[ea]+/g, 'e') : w).replace(/(.)\1+/g, '$1')
const RIGHT = new Map(['excel', 'sheet', 'spreadsheet', 'workbook', 'word', 'document', 'powerpoint', 'presentation', 'slide', 'slideshow', 'website', 'webpage'].flatMap((w) => [w, w + 's']).map((w) => [bare(w), w]))
const spelled = (s) => s.replace(/\b[a-z]{4,16}\b/gi, (word) => { const w = word.toLowerCase(); return RIGHT.get(bare(w)) || [...w.slice(1)].map((c, i) => RIGHT.get(bare(w.slice(0, i) + c + w[i] + w.slice(i + 2)))).find(Boolean) || word })
const lastOf = (re, s) => [...s.matchAll(re)].reduce((n, m) => Math.max(n, m.index + m[0].length), -1)
const byName = (line, k) => [...line.matchAll(/(?:^|[\s"'(\x60])([\w-][\w .-]{0,80}?(\.(?:xls[xm]|docx|pdf|pptx|csv|html?)))\b/gi)].some((m) => {
  // "Put the .csv files there" names a kind of file and no file.
  const name = /[\w-]+\.\w+$/.exec(m[0])
  if (!name || !k.ext.includes(m[2].toLowerCase())) return false
  const before = line.slice(0, m.index + m[0].length - name[0].length)
  return meant(before, line) && lastOf(NEW, before) > lastOf(USED, before)
})
// "Turn the sales file into a chart i can put in an email": a workbook cannot be put into a mail, and a picture can. So this kind counts only where no
// other file is wanted, the chart itself is what is to be made, and the request says that it goes somewhere or that a whole file becomes a chart.
const PICTURE = { name: 'a picture of the chart', ext: ['.png', '.svg', '.jpg', '.jpeg'], how: 'run_python and matplotlib (savefig with dpi=200 and bbox_inches="tight", with a title, names on the axes and readable labels), never as a workbook that the person has to copy the chart out of' }
// "A bar chart picture", "a graph image", "a chart as a png": the picture is named outright (issue 409).
const SHOT = String.raw`(?:(?:pictures?|images?|photos?|pics?|pngs?|jpe?gs?|svgs?|graphics?)(?:\s+files?)?)`
const CHART = String.raw`(?:(?!(?:an?|i|we|you|it|is|are|excel|word|power ?point|of|from|in|into|for|with|without|about|and|or|to|on|by|as|that|which|the|my|our|your|his|her|their|story|novel|book|movie|film|garden|land|comparison|conversion|reference|habits?|behaviou?r|feelings?|cleaning|meal|feeding|potty)\b)[\p{L}\d'’-]+,?\s+){0,5}?(?:(?:bar|pie|line|column|area|donut|doughnut)\s?(?:charts?|graphs?|diagrams?)|charts?|graphs?|plots?|histograms?)(?:\s+${SHOT})?` + END
const DRAWN = new RegExp(String.raw`\b(?:make|create|build|generate|prepare|produce|draw|plot|design|render|give|get|need|want)\s+(?:me\s+|us\s+)?(?:(?:an?|another|one|some|two|three|the)\s+)?(?:${SHOT}\s+(?:of|with|showing)\s+(?:an?\s+)?)?${CHART}|\b(?:turn|convert|transform|put|make|visuali[sz]e|show|see|view|plot|summari[sz]e|export|save|render|draw)\b[^!?;\n]*?\s(?:into|as|in|to)\s+(?:(?:an?|one|some)\s+)?${CHART}|(?:^|[,;:]|\b(?:please|pls|and|then|can you|could you))\s*(?:plot|chart|graph|visuali[sz]e)\s+(?:me\s+)?(?:(?:the|my|our|this|these|all)\b|[\w-]+\.(?:csv|tsv)\b)|^\s*(?:(?:an?|one)\s+)?(?:(?!(?:the|this|that|these|those|my|our|your|his|her|their|its?|is|are|was|were|in|on|of|why|what|how)\b)[\p{L}-]+\s+){0,3}?(?:charts?|graphs?|plots?|histograms?)\s+${SHOT}\s+(?:of|from|for)\b(?![^.!?;\n]*(?<!\b(?:what|which|that|who) )\b(?:is|are|was|were|looks?|seems?|isn|aren|wasn|doesn|didn|wrong|broken|blurry|missing|cut off)\b)`, 'iu')
const MAIL = String.raw`(?:e-?mails?|mails?|newsletters?|messages?|messengers?|chats?|whats ?app|slack|teams|discord|outlook|gmail|linkedin|instagram|facebook|twitter|tweets?|posts?|texts?|documents?|docs?|reports?|articles?|letters?)`
const PLACED = new RegExp(String.raw`\b(?:put|puts|paste|drop|insert|use|stick|embed|include|add|attach|place|send)\b[^.,;!?\n]{0,20}?\s(?:in|into|to|on|by|via|with|inside)\s+(?:(?:an?|the|my|our|this|that|his|her|their)\s+)?(?:[\p{L}-]+\s+){0,2}?${MAIL}\b`, 'iu')
const SENT = new RegExp(PLACED.source + String.raw`|\b(?:for|in|by|via|to)\s+(?:(?:an?|the|my|our|this|that)\s+)?(?:[\p{L}-]+\s+){0,2}?(?:e-?mail|mail|newsletter|message|whats ?app|slack|tweet|(?:linkedin|instagram|facebook|twitter|social media) post)\b|\b(?:i|we|that|to|can)\s+(?:(?:can|could|will|want to|need to|have to|must|just|then|easily|directly)\s+)*(?:e-?mail|send|share|paste|post|forward|attach)\b|\be-?mail(?:able|[- ](?:ready|friendly))\b|\b(?:an?|as|the)\s+(?:[\p{L}-]+\s+){0,2}?(?:png|jpe?g|svg|image|picture)\b|\b(?:charts?|graphs?|plots?|histograms?|diagrams?)\s+${SHOT}\b`, 'iu')
const WHOLE = /\b(?:turn|convert|transform)\s+(?:(?:the|my|our|this|these|that|all)\s+)?(?:(?:[\p{L}-]+\s+){0,3}?(?:file|csv|data|export|numbers|figures)|[\w-]+\.(?:csv|tsv|txt|json))\s+into\b/iu
// "A chart in my workbook", "a graph on slide 3" and "an interactive chart" are no picture. Neither is a chart whose file has a name already.
const HELD = /\b(?:in|into|inside|on|onto|to|within)\s+(?:[^\s,;]+\s+){0,3}?(?:excel|xlsx|[^\s,;]+\.(?:xls[xm]|docx|pptx|pdf)|(?:spread|work)? ?sheets?|(?:work ?)?books?|tabs?|cells?|slides?|decks?|presentations?|power ?point|word|pdf|(?:web ?)?page|(?:web ?)?site|dashboard|documents?|docs?|reports?)\b/i
const LIVE = /\b(?:interactive|animated|clickable|gifs?|html|web ?(?:page|site|app)s?|dashboard|artifact|canvas|ascii|mermaid|chart\.js|react|d3|plotly)\b|[\p{L}\d_-]\.(?:png|jpe?g|svg|gif|webp|html?|docx|pptx|pdf)\b/iu
const NAMED = new RegExp(String.raw`(?:charts?|graphs?)(?:\s+${SHOT})?$`, 'i')
function picture(all) {
  if (LIVE.test(all)) return false
  return all.split(/(?<=[.!?;])\s+|\n+/).some((line) => {
    const m = DRAWN.exec(line), end = m && m.index + m[0].length, after = m && line.slice(end)
    if (!m || !meant(line.slice(0, m.index), line) || CODE.test(m[0]) || TOOL.test(after)) return false
    // "Chart of accounts", "seating chart" and "graph paper" are something else. "Plot the sales" has no such word.
    if (NAMED.test(m[0]) && !require('./sheet-charts.cjs').REAL.test(m[0] + after.slice(0, 20))) return false
    if (/\bplots?$/i.test(m[0]) && /^\s+(?:of land|(?:for|of) (?:\S+ ){0,3}(?:story|novel|book|movie|film|play|garden))\b/i.test(after)) return false
    return !HELD.test(after.replace(PLACED, ' ').replace(/\b(?:not|no|without|instead of|rather than)\b[^,;.]*/gi, ' ')) && (SENT.test(all) || WHOLE.test(m[0]))
  })
}
// "Submit it as a Word/PDF file", "as PDF or Word": one of the two is enough, and nobody wants both.
const NAMES = [[1, String.raw`(?:(?:ms|microsoft) )?word|\.?docx`], [2, String.raw`\.?pdf`], [0, String.raw`(?:(?:ms|microsoft) )?excel|\.?xlsx|spread ?sheet`], [4, String.raw`\.?csv`], [3, String.raw`(?:(?:ms|microsoft) )?power ?point|\.?pptx`]]
const ONE = NAMES.map(([, w]) => `(?:${w})`).join('|'), FORM = String.raw`(?:[ -](?:file|document|doc|workbook|presentation|deck|format|version))`
const PAIRS = new Map(), EITHER = new RegExp(String.raw`(?<![\p{L}\d.])(?<![\p{L}\d]\.)(${ONE})${FORM}?s?(?:\s*/\s*|\s+(?:and/)?or\s+(?:(?:as|in|to)\s+)?(?:an?\s+)?)(${ONE})(?:${FORM}s?)?(?![\p{L}\d])`, 'iu')
const kindOf = (word) => KINDS[NAMES.find(([, w]) => new RegExp(`^(?:${w})$`, 'i').test(word))[0]], USUAL = ['Excel file', 'Word file', 'PDF file', 'PowerPoint file', 'CSV file']
function either(line) {
  const m = EITHER.exec(line), [a, b] = m ? [kindOf(m[1]), kindOf(m[2])] : []
  if (!m || a === b) return null
  const key = a.ext[0] + b.ext[0]
  if (!PAIRS.has(key)) PAIRS.set(key, { name: a.name.replace(/ file$/, '') + ' or ' + b.name.replace(/^an? /, ''), ext: [...a.ext, ...b.ext], how: a.how === b.how || [a, b].some((k) => k.ext[0] !== '.docx' && k.ext[0] !== '.pdf') ? `${a.how} (or, for the other kind, ${b.how})` : a.how, either: [a.ext[0], b.ext[0]] })
  return { a, b, both: PAIRS.get(key), line: line.slice(0, m.index) + USUAL[KINDS.indexOf(a)] + line.slice(m.index + m[0].length) }
}
// The kinds of file that a request wants to have made. Only the clear ones.
function wanted(ask) {
  // Of a very long text only the start and the end are read, and a list of what to hand in. The rest is mostly material. Where they name no file, the
  // orders between them count, see long-brief.cjs: an assignment says what to submit before its lessons begin (issue 420).
  const brief = require('./long-brief.cjs'), given = spelled(String(ask || '').slice(0, brief.MOST)), long = given.length > brief.LONG, all = long ? given.slice(0, brief.HEAD) + '\n' + given.slice(-brief.TAIL) : given
  const out = long && brief.reading(given) ? [] : listed(given)
  named(all, out)
  const orders = long && !out.length ? brief.orders(given).join('\n') : ''
  if (orders) named(orders, out)
  if (!out.length && (picture(all) || (orders && picture(orders)))) out.push(PICTURE)
  return out
}
// What stands in a list of what has to be handed in.
function listed(given) {
  const out = []
  let due = false
  for (const row of given.split(/\n+/)) {
    const head = DUE.exec(row)
    due = !!head || (due && /^\s*(?:[-*•–]|\(?\d+[.)]|\[.?\])\s*\S/.test(row))
    const item = due ? row.slice(head?.[0].length || 0) : ''
    if (!item.trim() || REFUSES.test(item.split(/[.(,]/)[0])) continue
    const pair = either(item)
    for (const k of KINDS) {
      const m = k.due.exec(item)
      if (pair && (k === pair.a || k === pair.b)) { if (m && !out.includes(pair.both)) out.push(pair.both) }
      else if (m && !/\b(?:from|using|based on|read|open|attached|existing)\s+(?:\S+\s+){0,3}$/i.test(item.slice(0, m.index)) && !out.includes(k)) out.push(k)
    }
  }
  return out
}
// What the sentences name. "out" holds what is known already.
function named(all, out) {
  const film = SPOKEN.test(all) && !COMPUTED.test(all)
  for (const whole of all.split(/(?<=[.!?;])\s+|\n+/)) {
    const pair = either(whole), said = pair ? pair.line : whole, before = new Set(out)
    sentence(said, all.trim() === whole.trim(), film, out)
    // Only where the sentence wants the first of the two. What it names beside them stays a wish of its own.
    if (pair && out.includes(pair.a) && !before.has(pair.a)) out.splice(0, out.length, ...new Set(out.flatMap((k) => (k === pair.a ? pair.both : k === pair.b && !before.has(k) ? [] : k))))
  }
}
function sentence(said, alone, film, out) {
  // "Explain how it works and make a short Word report": the second half is a wish of its own.
  const line = unsourced(said).replace(LEFTOUT, ' ').replace(/(?<=\s)\.(?=(?:xls[xm]|docx|pptx|pdf|csv|html)\s+\p{L})/giu, '').replace(film ? /\bscripts?\b/gi : /$^/, 'text').replace(/^\s*(?:(?:please|can you|could you|now|and|then|hi|hey|hello)[, ]+)*(?:explain|describe|tell me|show me)\b[^!?;]*?(?:,|\b(?:and|then))\s+(?:(?:also|then|please)\s+)*(?=(?:make|create|build|generate|prepare|produce|draft|write|put|turn|convert|export|save)\b)/i, '')
  // A sheet with "a Revenue formula" is still a sheet.
  const plain = (/\.xls[xm]\b/i.test(line) ? line.replace(/\bformula\b/gi, '') : line).replace(PLAINLY, '')
  if (plain.length < line.length && PROGRAM.test(plain)) return
  const clear = !NOT.test(line) && !CODE.test(plain)
  for (const k of KINDS) if (byName(line, k) && !out.includes(k)) out.push(k)
  // "Excel sheet for our trip please" has no verb and is as clear.
  if (clear && (/\b(?:please|pls|plz)\b|:/i.test(line) || (line.match(/\d+(?:[.,]\d+)*/g) || []).length >= 3) && !/\?/.test(line) && !OTHER.test(line)) for (const k of KINDS) if (k.first.test(line) && !out.includes(k)) out.push(k)
  // "Budget spreadsheet for my coffee shop" and "excel sheet to plan a school event": the whole message is the name of what is wanted, and nothing
  // in it says that something is so, or was.
  if (clear && !out.length && alone && line.length <= 200 && !/\?/.test(line) && !OTHER.test(line) && !SAYS.test(line)) for (const k of KINDS) if (k.ext[0] === '.xlsx' && k.first.test(line) && !out.includes(k)) out.push(k)
  // "A to do list with a black and white theme": colours and buttons only exist on a page.
  if (clear && MAKE.test(line) && !out.length && DESIGNED.test(line) && STYLED.test(line.replace(/\bof\b.*?(?=\b(?:with|in|for|that|and has)\b|$)/gi, ' ')) && !ELSEWHERE.test(line)) out.push(KINDS.at(-1))
  // "Compare the two plans in a spreadsheet": "a" is a new one.
  for (const k of KINDS) if (k.into.test(plain) && meant(k.into.exec(plain)[0], plain) && !out.includes(k)) out.push(k)
  if (!MAKE.test(plain)) return
  for (const k of KINDS) {
    const m = k.find.exec(plain)
    if (!m || (k.only && !k.only.test(plain)) || !MAKE.test(plain.slice(0, m.index + 4)) || !meant(plain.slice(0, m.index), plain) || CODE.test(m[0]) || TOOL.test(plain.slice(m.index + m[0].length))) continue
    if (!out.includes(k)) out.push(k)
  }
}
// "Make me a spreadsheet for youtube": a table to fill in. It needs no facts, so nobody has to be asked before it is made. A fact is what the
// request points at, what somebody has, an amount that only the person knows, a sum to work out, and a wish to be asked. "A spreadsheet of running
// processes" and "with laptop prices" say what stands in it: that has to be looked up and must not stay empty. So only a purpose counts.
const POINTS = /\b(?:this|these|those|them|above|below|attached|uploaded|existing|same|again|both|either|which|last|previous)\b|\bthat (?:in|into|as|to|is|was|are)\b|(?<!\b(?:open|show|display|view) )\bit (?:in|into|as|to|an?)\b|(?<!\btrack )\b(?:of|with|from|using|listing|showing|containing) (?:(?:all|every|each|only|just) )*(?:of )?(?:the|my|our|your|his|her|their|its)\b|\b(?:make|create|build|do|write|prepare|set up) (?:me )?(?:my|our|his|her|their)\b/i
const GIVEN = /\d|\b(?:(?<!\b(?:excel|xlsx|word|pdf|csv|powerpoint|html) )files?|folder|reports?|csv|exports?|data|numbers|figures|results|answers|statements?|compar\w+|calculat\w+|convert|summari[sz]\w+|analy[sz]\w+|forecasts?|work out|figure out|how (?:much|many|long)|versus|vs|split\w*|owes?|ask me|ask first|let me|questions?|i(?:['’]?ll| will| can) (?:tell|give|send|type|provide))\b/i
const OWED = /\b(?:invoices?|bills?|receipts?|quot(?:e|ation)s?|offers?|estimates?|loans?|mortgages?|debts?|salar(?:y|ies)|wages?|pay ?(?:rolls?|slips?|checks?|ments?)|repayments?|instal?lments?|tax(?:es)?|interest|contracts?)\b/i, OPEN = /\b(?:templates?|blank|empty|to fill in|track\w*|log|planner|checklist)\b/i
const HOLDS = /(?<!\btrack )\b(?:of|with(?! (?:[\w-]+ ){0,3}?(?:formulas?|columns?|rows?|totals?|sums?|subtotals?|categor(?:y|ies)|charts?|graphs?|colou?rs?|headers?|headings?|tabs?|sheets?|sections?|drop ?downs?|check ?box(?:es)?|design|layout|formatting|fields?|months?|weeks?|days?|income|expenses)\b)|about|listing|showing|containing|who|where|or)\b|\b(?:prices?|rates?|weather|news|current(?:ly)?|today\S*|latest|live|upcoming)\b/i, PURPOSE = /\bfor\b|\bto (?:track|plan|log|record|note|manage|organi[sz]e|keep)\b|\b(?:budget\w*|expenses?|plan\w*|diary|journal|attendance|roster|inventory|schedule|timetable|calendar|savings|chores?|habits?|workouts?|goals?|(?<!\b(?:an?|new|excel) )lists?)\b/i
// "A household budget for a family of four", "with all 12 months", "I will fill in the numbers": the person names no amount and no source, so
// nobody knows one, and the cells stay empty in this budget too.
const MONEY = /(?<!\p{L})(?:budget\p{L}*|(?:income|expenses?|spending|savings|cash ?flow|money|finances?) (?:track\p{L}*|plan\p{L}*|sheet|template|spread ?sheet|overview|log)|(?:track|plan|manage|organi[sz]e|split|record) (?:(?:my|our|the|all|shared|monthly|weekly|daily|yearly) )*(?:income|expenses?|spending|savings|bills|money|finances?))(?!\p{L})/iu
const KNOWN = /\b(?:attached|uploaded|existing|files?|folder|reports?|csv|exports?|data|results|answers|statements?|convert|summari[sz]\w+|analy[sz]\w+|forecasts?|compar\w+|owes?|ask me|ask first|questions?|invoices?|loans?|mortgages?|salar(?:y|ies)|tax(?:es)?|weather|news|latest|live|prices?|rates?|example|sample|demo|realistic|typical|average|estimate (?:the|my|our)|fill (?:it|them) (?:in|out) (?:for|with)|based on|from|using|this|these|those|same|again)\b/i
function budget(ask, s, kinds) {
  return kinds.length > 0 && kinds.every((k) => k.ext[0] === '.xlsx') && ask.length <= 300 && MONEY.test(s) && !KNOWN.test(s) && !require('./given.cjs').amounts(ask).length && !/[$€£¥]\s*\d|\d\s*(?:[$€£¥%]|k\b|usd|eur|gbp|dollars?|euros?|bucks)/i.test(s)
}
// "A wedding budget spreadsheet for $15,000": that is the sum to stay within, and what the parts cost is still open.
const CAP = /(?:\b(?:budget|limit|cap|max(?:imum)?|total|spend(?:ing)?|up to|under|below|within|at most|(?:no|not) more than)\b(?: (?:of|is|to|for|at|about|around))*:? ?[$€£]?\d|\b(?:for|with|on)(?: (?:about|around))? (?:[$€£] ?\d|\d[\d.,]*k? ?(?:[$€£]|(?:dollars?|euros?|pounds?|bucks|usd|eur|gbp)\b))|\d[\d.,]*k? ?(?:[$€£]|dollars?|euros?|pounds?|usd|eur|gbp)? (?:budget|limit|max(?:imum)?)\b)/i
function limit(ask) {
  const s = String(ask || ''), all = [...s.replace(/(?<![$€£] ?)\b(?:19|20)\d\d\b(?! ?(?:[$€£]|dollars?|euros?|pounds?|bucks|usd|eur|gbp))/gi, (y) => ' '.repeat(y.length)).matchAll(/[$€£]?\s?(\d[\d,.]*\d|\d)(k)?\b\s?(?:[$€£]|(?:dollars?|euros?|pounds?|bucks|usd|eur|gbp)\b)?/gi)]
  if (all.length !== 1 || !MONEY.test(s) || !CAP.test(s) || /\b(?:earn\w*|income|salar(?:y|ies)|wages?|paid|get|make \d|months?\b.{0,12}\bof)\b/i.test(s)) return null
  const [m, n, k] = all[0], sum = Number(n.replace(/[,.](?=\d{3}(?!\d))/g, '').replace(',', '.')) * (k ? 1000 : 1)
  return sum >= 50 ? { sum, rest: (s.slice(0, all[0].index) + s.slice(all[0].index + m.length)).replace(/\b(?:of|for|with|on|up to|under|below|within|at most|(?:no|not) more than)\s*(?=$|[.,;!?]| (?:in|as|and|with)\b)/gi, ' ').replace(/\s+/g, ' ').trim() } : null
}
const blank = (ask) => unknown(ask) || !!(limit(ask) && unknown(limit(ask).rest))
function unknown(ask) {
  const s = spelled(require('./required-call.cjs').plain(ask)).replace(/\b(?:19|20)\d\d\b/g, ' '), kinds = wanted(ask)
  if (budget(String(ask || ''), s, kinds)) return true
  return kinds.length > 0 && !kinds.includes(PICTURE) && s.length <= 200 && !POINTS.test(s) && !GIVEN.test(s) && !HOLDS.test(s) && (OPEN.test(s) || (kinds.every((k) => k.ext[0] === '.xlsx') && PURPOSE.test(s) && !OWED.test(s)))
}
// A new file of this kind: in the project, or anywhere a step of this turn speaks of.
function made(kind, folder, since, said = '') {
  const fresh = (file) => {
    try {
      const s = fs.statSync(file)
      return s.isFile() && s.size > 0 && Math.max(s.mtimeMs, s.ctimeMs) >= since - 1000
    } catch {
      return false
    }
  }
  const fits = (f) => kind.ext.includes(path.extname(f).toLowerCase())
  let left = 6000
  const look = (dir, deep) => {
    let list
    try { list = fs.readdirSync(dir, { withFileTypes: true }) } catch { return false }
    for (const e of list) {
      if (!left--) return true
      const full = path.join(dir, e.name)
      if (e.isDirectory() ? deep < 5 && !/^(?:node_modules|\.git|__pycache__|\.venv)$/i.test(e.name) && look(full, deep + 1) : fits(e.name) && fresh(full)) return true
    }
    return false
  }
  if (look(folder, 0)) return true
  for (const m of String(said).replaceAll('\\\\', '\\').matchAll(/[a-z]:[\\/][^\r\n"'<>|*?]{1,400}?\.[a-z]{3,4}\b/gi)) if (fits(m[0]) && !/[\\/]attachments[\\/]v1[\\/]files[\\/]/i.test(m[0]) && fresh(m[0])) return true
  return false
}
const workbook = (folder, since, said) => made(KINDS[0], folder, since, said)
const missing = (ask, folder, since, said) => (folder && since ? wanted(ask).filter((k) => !made(k, folder, since, said)) : [])
const list = (kinds) => kinds.map((k) => k.name).join(' and ')
// Who asks to compare or to find out something wants to hear the result, too, and not only the name of the file.
const TELLS = /\b(?:compar\w*|versus|vs\.?|analy[sz]\w*|which (?:one|is|has|of|\w+ (?:is|has|costs?|makes?))|(?:best|cheapest|worst|better) (?:one|option|deal|choice)|recommend\w*|find out|how (?:much|many)|calculate|work out|figure out|reconcil\w*)\b|(?<!\p{L})(?:vergleich|berechn|auswert)\p{L}*/iu
// "books" are attached workbooks that the person wants to have changed, see attached-book.cjs. No new one is made then.
const note = (all, ask, books) => {
  const kinds = books ? all.filter((k) => k.ext[0] !== '.xlsx') : all
  return [books && require('./attached-book.cjs').way(books) + (kinds.length ? '' : ' At the end say its name and what you changed in one sentence, and answer what else the request asks.'), kinds.length && fresh(kinds, ask)].filter(Boolean).join('\n')
}
// A chart in a document is a picture that somebody has to draw first. A workbook gets its own, see sheet-charts.cjs.
const drawn = (kinds, ask) => {
  const paper = kinds.find((k) => /^\.(?:docx|pdf|pptx)$/.test(k.ext[0]))
  if (!paper || kinds.some((k) => k.ext[0] === '.xlsx') || !require('./sheet-charts.cjs').paper(ask)) return ''
  return ` It has to show a chart as well: draw it with run_python and matplotlib from the calculated numbers and save it as a .png in the project folder. ${paper.ext[0] === '.pptx' ? 'Then give its path as the image of its slide.' : 'Then write the text once into a .md file with # headings and tables, put the chart into it as ![what it shows](name.png), and turn that file into the finished one with convert_doc.'}`
}
const fresh = (kinds, ask) =>
  `The person wants ${list(kinds)} (${kinds.map((k) => (k.either ? k.either.join(' or ') + ', one of them is enough' : k.ext[0])).join(', ')}) that can be opened, not text in the chat. Look at the sources first if there are any. Then make the file in the project folder with ${kinds.map((k) => k.how).join('; ')}, under a short clear name. At the end say its name in one sentence${TELLS.test(String(ask || '')) ? ', and then in one to three more what comes out of it, with the numbers of each thing that the request asks about' : ''}.${drawn(kinds, ask)}${blank(ask) ? ' What is not known yet needs no question: leave those cells empty for the person to fill in, and make the file now.' + (kinds.some((k) => k.ext[0] === '.xlsx') ? ' Its totals and everything that follows from other cells are formulas from the start: "=SUM(ABOVE)" in each amount column of a total row, and for example =B2-C2 under "Remaining".' : '') : ''}`
// "Write a python script that ...": the person wants to keep the script, not only its result.
const SCRIPT = /\b(?:write|make|create|build|code|generate|give me|need|want)\b.{0,30}?\b(?:(python|powershell|batch|bash|shell|node(?:\.?js)?|javascript|js|autohotkey|ahk) (?:script|program|tool)|(?:script|program) in (python|powershell|batch|bash|node(?:\.?js)?|javascript))\b/i
const script = (ask) => {
  const said = String(ask || ''), m = said.length <= 4000 && SCRIPT.exec(said)
  if (!m || NOT.test(said)) return ''
  return `The person wants to keep the ${(m[1] || m[2]).toLowerCase()} script. Save it as a file with a short clear name in the project folder with write${/\b(?:run|execute|start|try|test)\b/i.test(said) ? ', then run that file with pwsh and give its result' : ''}. At the end say its name in one sentence.`
}
module.exports = { wanted, blank, limit, wallet: (ask) => MONEY.test(spelled(String(ask || ''))), made, workbook, EXCEL: KINDS[0], missing, list, note, script, TELLS }
