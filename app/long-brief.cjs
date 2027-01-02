'use strict'
// A long message is mostly material: an assignment with its lessons, a tender with the handbook, the messages of a whole morning. What is to be made of it
// stands somewhere in the middle: "Please write your project in MLA format and submit it as a Word/PDF file." Only a sentence that is an order to the
// reader counts there. Most of the text only speaks about files, and a file that nobody asked for is worse than one that was missed.
const MOST = 40000, LONG = 4000, HEAD = 1000, TAIL = 1500
// "Summarize this", "translate it", "what does she want?": the text is there to be read, and its orders are meant for somebody else. "Review the ledger"
// is work, and "Review of the third quarter" and "Grade 10 project" are titles.
const ABOUT = /\b(?:what|this|that|it|these|those|them|above|below|following|everything|articles?|texts?|chapters?|thread|e-?mails?|document|story|brief|assignment|instructions|syllabus|contract|lease|policy|posting|letter|essay|paper|me)\b/i
const AT = String.raw`(?:^|[,;:.!?]\s*|\b(?:please|pls|plz|just|and|then|to|me|you|u|can|help)\s+)`
const READS = new RegExp([
  String.raw`${AT}(?:summari[sz]e|sum (?:it|this|that) up|tl;?dr|translate|proof ?read|rewrite|rephrase|reword|paraphrase)\b(?! of\b)`,
  String.raw`${AT}(?:explain|review|critique|grade|rate|shorten|simplify|polish|correct|understand|interpret|describe|discuss|check|fact[- ]?check|extract|quote|find|list|tell|let me know|count|remember|memori[sz]e|highlight|pull out|look at|read (?:through|over)|go (?:through|over))\b(?! of\b| ?\d)(?=[^.!?\n]{0,50}?${ABOUT.source})`,
  String.raw`${AT}(?:(?:reply|respond|answer) (?:to )?(?:this|that|these|it|him|her|them|the (?:e-?mails?|mails?|messages?|letter))|(?:fix|check|improve|clean up) (?:the |my |this |any )?(?:grammar|spelling|typos?|wording|text|email|writing)|compare (?:this|these|both|the two) (?:articles?|texts?|briefs?|documents?|stor(?:y|ies)|essays?|versions?|letters?|contracts?))\b`,
  String.raw`\b(?:a|an|the|quick|short|brief) (?:(?!executive)\w+ )?(?:summary|overview|gist|recap|translation|reply|response|answer|explanation|tl;?dr) (?:of|to|for|about|in)\b|\b(?:key|main) (?:points?|takeaways?|ideas?)\b|\b(?:your|any) (?:thoughts|opinions?|feedback|take)\b|\bthoughts\s*\?`,
  String.raw`\b(?:into|in|to|as) (?:\w+ ){0,2}?(?:bullet(?: point)?s|bullet points|plain (?:english|words|language)|simple(?:r)? (?:words|terms|english)|english|spanish|german|french|italian|portuguese|dutch|polish|turkish|arabic|urdu|hindi|chinese|japanese|korean|russian|(?:one|two|three|four|five|\d+) (?:sentences?|paragraphs?|lines?|words))\b`,
].join('|'), 'im')
// "You are an accountant. Review this ledger." is a job from its first word on.
const ROLE = /^\W*(?:you are|you['’]re|act as|imagine you)\b/i
// "Write me a cover letter for this job", "turn this into flashcards", "make it sound nicer": the person has said what comes out of it.
const OTHER = /\b(?:make|create|write|draft|generate|prepare|build|give|get|need|want|do)\s+(?:me |us )?(?:an? |some |the |my |\d+ )?(?:[\p{L}-]+ ){0,2}?(?:cover letters?|letters?|e-?mails?|messages?|posts?|tweets?|captions?|flash ?cards?|quiz(?:zes)?|questions?|check ?lists?|to-?do lists?|lists?|tables?|timelines?|time ?tables?|schedules?|calendars?|outlines?|notes|cheat ?sheets?|(?:study|meal|lesson|action|work(?:out)?|day|week(?:ly)?) (?:plans?|guides?|sheets?)|poems?|songs?|jokes?|speech(?:es)?|titles?|headlines?|mind ?maps?|feedback)\b|\b(?:turn|convert|change|make)\b[^.!?\n]{0,60}?\binto\b|\bmake (?:it|this|that|them)\b(?!\s*(?:$|[.,;:!?\n]|(?:for|by|in|as|with|and|happen|please|pls|plz|now|today|tonight|asap|from|like|exactly|all)\b))\s+\w|\b(?:quiz|test|teach) me\b/iu
const QUESTION = /^\W*(?:(?:hi|hey|hello|ok|so|and|but|quick question)\W+)*(?:(?:what|whats|how|why|who|when|where|which|is|are|does|do|did|should|would|was|were|has|have)\b[^?]*\?\s*$|(?:what|what['’]?s|how|why|who|which|is|are|does|did|should|can i|could i)\b[^.!?\n]{0,200}$)/i
// "Review the brief and build the deliverable": the work itself is wanted after all.
const DOES = /(?<!\b(?:don['’]?t|not|never|without) )(?:\b(?:build|create|make|prepare|produce|write|finish|complete|draft|deliver|assemble|put together|work on|solve)\s+(?:[\w'’-]+\s+){0,5}?(?:deliverables?|reports?|projects?|assignments?|homework|essays?|papers?|documents?|files?|workbooks?|spreadsheets?|presentations?|decks?|it all|everything)\b|\b(?:build|make|create|write|draft|prepare|finish|complete) (?:it|this|that|them)\b(?=\s*(?:$|[.,;:!?\n]|(?:for|by|in|as|with|and|happen|please|pls|plz|now|today|tonight|asap|from|like|exactly|all)\b))|\bdo (?:this|it|my|the|all|everything|what (?:it|he|she|they))\b|\b(?:turn|get|make)\b[^.!?\n]*\binto (?:an? |the )?(?:\w+ ){0,3}(?:deliverables?|reports?|documents?|files?)\b)/i
// Words of somebody who has a job to get done.
const JOB = /\b(?:(?:my|our|for) (?:\w+ )?(?:class|course|grade|school|manager)|take care of (?:it|this)|handle (?:it|this)|assignments?|homework|projects?|deliverables?|reports?|labs?|essays?|papers?|rubric|briefs?|proposals?|tenders?|rfp|tasks?|due|deadline|(?:turn|hand)(?:ing)? in|submit|tonight|tomorrow|before \d|by (?:mon|tues|wednes|thurs|fri|satur|sun)day|board|committee|client|boss|teacher|professor|you are an?|your (?:role|job)|(?:do|finish|complete|build|make|create|prepare|write|draft) (?:this|it|all|my|our|the|an?)\b|(?:put|pull) (?:\w+ ){1,4}together|(?:do|build|make|create) what|follow (?:the|these|all)|grants?|applications?)\b/i
// A heading below which the work is described, and one below which the material begins. An appendix goes on to the end, whatever its own headings say,
// unless the list of what has to be handed in stands below it.
const START = /^[#*\s\d.)]*(?:[\p{L}\d&/,'’()-]+ ){0,6}?(?:instructions?|deliverables?|requirements?|formatting|format|submission|submitting|directions|tasks?|assignment|guidelines?|what (?:you|to|we)|your (?:task|job|role)|outputs?|expectations)\b[^.!?]{0,50}$/iu
const SAYS = /\b(?:is|are|was|were|has|have|must|should|needs?|includes?|shows?|uses?|with)\b/i
const SURE = /\b(?:deliverables?|assignment|your (?:task|job)|what (?:you|we|to)\b.{0,24}?\b(?:submit|hand in|turn in|deliver))\b/i
const MATERIAL = /\b(?:readings?|lessons?|chapters?|articles?|examples?|samples?|background (?:text|reading|information|material)|case text)\b/i
const ANNEX = /\b(?:append(?:ix|ices)|annex(?:es)?|excerpts?|transcripts?|archived?|footnotes?|handbook|pasted|(?:for )?reference (?:materials?|notes?|contexts?|only|texts?|documents?)|(?:source|supporting|supplementary) (?:texts?|materials?|documents?|readings?)|original message|forwarded message)\b/i
// "THESE ARE THE LESSONS THAT CAN HELP 1. The Celestial Sphere", in the middle of a line.
const SHOUTED = /\b(?:THESE|HERE|BELOW|FOLLOWING|PASTED|REFERENCE|APPENDIX)\b[A-Z ,&'’-]{0,60}\b(?:LESSONS?|READINGS?|ARTICLES?|CHAPTERS?|NOTES|EXCERPTS?|HANDBOOK|MATERIALS?|TRANSCRIPTS?|APPENDIX)\b/
// A mail, or messages of several people. There "I need a PDF of that" and "send it to me as a PDF" are said to somebody else.
const THREAD = /^\s*(?:\[?\d{1,2}[:.]\d{2}(?::\d{2})?\s?(?:[ap]m)?\]?\s*[-–]?\s*\p{L}|(?:from|sent|subject|von|betreff):\s|on .{5,60} wrote:|(?:(?:best|kind|warm)(?:est)? )?(?:regards|wishes)\b|sincerely\b|(?:many )?thanks,?\s*$|cheers,?\s*$)|\n\s*(?:hi|hello|dear|hey) \p{Lu}[\p{L}. ]{1,30},?\s*$/imu
const LEAD = /^\s*(?:(?:[-*•–>#]+|\(?\d{1,2}[.)](?=\s)|\(?[a-z][.)](?=\s)|\[[^\]\n]{1,24}\]|(?:step|task|part|phase)\s*\d+\s*[:.)–-]?)\s*)+/iu
const SPEAKER = /^(?:\p{Lu}[\p{L}.'’-]*(?: \p{Lu}[\p{L}.'’-]*){0,3}(?: \([^)\n]{1,40}\))?|[\p{L} ]{1,30}):\s+/u
const MAKES = String.raw`(?:submit|deliver|hand in|turn in|save|export|write|create|build|prepare|produce|make|generate|draft|compile|assemble|design|develop|convert|format|compose|present|include|add|insert|embed|draw|plot)`, HANDS = String.raw`(?:send|return|provide|upload|attach|put|give)`
const GENTLE = String.raw`(?:(?:then|also|please|pls|kindly|finally|lastly|next|now|just|and|first|afterwards?)[, ]+)*`
// The words that an order begins with. Only then is what stands behind "and" an order as well: "Vendors fill in the form and submit a PDF" is a rule.
const BIDS = new RegExp(String.raw`^${GENTLE}(?:${MAKES}|${HANDS}|calculate|compute|analy[sz]e|compare|review|read|use|using|research|find|choose|pick|select|complete|finish|do|estimate|identify|summari[sz]e|describe|explain|list|check|take|based on|collect|gather|conduct|measure|construct|evaluate|assess|outline|plan|work|answer|solve|show|cite|ensure|make sure)\b`, 'iu')
const FIRST = (verbs) => new RegExp(String.raw`^${GENTLE}${verbs}\b`, 'iu')
// "Before Friday, build a deck", "When you are done, save it as a PDF". "When employees travel, submit ..." is a rule for always.
const AFTER = (verbs) => new RegExp(String.raw`^(?:before|after|by|for|in|using|based on|from|with|as|at|on|once|when|finally|lastly|next|then|also|first|secondly|thirdly)\b[^,;:.!?]{0,90}[,:]\s*${GENTLE}${verbs}\b`, 'iu')
const AND = (verbs) => new RegExp(String.raw`(?:[,;]|\b(?:and|then|or))\s+${GENTLE}${verbs}\b`, 'iu')
const MUST = String.raw`(?:must|should|shall|will|need to|needs to|have to|has to|are to|is to|(?:are|is) (?:required|expected|asked) to)`
const YOU = new RegExp(String.raw`(?:^|[,;:]\s+|\b(?:and|then)\s+)(?:you|students?|(?:each|every) (?:student|group|team)|(?:the )?(?:teams?|groups?|candidates?|applicants?|bidders?|participants?)) (?:then |also |each )?${MUST}\b(?!\s+(?:not|never|be able))[^.!?;]{0,160}?\b(?:${MAKES}|${HANDS})\b`, 'iu')
const THING = new RegExp(String.raw`^(?:(?:proposals|submissions|responses|papers|projects|essays|assignments)|(?:(?:the|your|this|our|all|final|finished|completed?|whole|entire|written|lab) ){1,4}(?:[\p{L}-]+ ){0,2}?(?:reports?|papers?|projects?|assignments?|work|submissions?|deliverables?|analysis|essays?|presentations?|documents?|files?|outputs?|results?|homework|memos?|plans?|proposals?|models?|matrix|responses?)) ${MUST} (?:also |not only )?(?:be|include|contain|have|show)\b(?!\s+(?:not|never))`, 'iu')
const NEED = new RegExp(String.raw`(?:^|[,;:.!?]\s+|\b(?:so|and|but|then|because)\s+)(?:(?:i|we)(?:['’]d| would)? (?:really )?(?:need|want|like)\b|(?:can|could|would) (?:you|u)\b[^.!?]{0,120}?\b(?:${MAKES}|${HANDS})\b)`, 'iu')
// "If ...", "to share it, ...", "all employees ...": a rule or a hint for everybody, and no order for this job.
const RULE = /^(?:if|unless|to (?!(?:complete|finish|pass|submit|hand in|get|receive|earn) )\p{L}+|whenever|(?:when|once|after|before) (?!(?:(?:you(?:['’]?re| are| have| finish)?\s*)?(?:(?:all )?done|finish\w*|complet\w*|mak(?:e|ing)|that|this|the|noon|tomorrow|tonight|\d|(?:mon|tues|wednes|thurs|fri|satur|sun)day)))\p{L}+|for (?:example|instance)|e\.g\.|such as|some|many|most|all (?!(?:submissions?|assignments?|projects?|papers?|work|homework|deliverables?)\b)|every|each (?!(?:student|group|team)\b)|any|no|employees|staff|vendors?|managers|departments?|people|users|companies|customers|(?:you|we|they|one) (?:can|could|may|might)|never|do not|don['’]?t)\b/iu
// How a program is used: "Click File, then Save As, and save the document as a PDF."
const PROGRAM = /\b(?:click|double-click|right-click|ribbon|toolbar|ctrl|cmd)\b|\btap (?:on|the)\b|\bpress (?:the|ctrl|enter|alt|f\d)\b|\bthe (?:\w+ ){0,2}(?:menu|dialog|settings)\b|\bfile\s*(?:>|→|menu)|\bsave as\b(?=\s*(?:[,.>]|and|then|from))/i
const QUOTED = /^["“”„«']|^[^"“”]*["“][^"”]*$/
// What the person says to the app itself: the first line, and the last one where it stands alone and is no end of the material ("Review this policy once a year.").
const TO_ME = /^\W*(?:please|pls|plz|can|could|now|so|ok(?:ay)?|just|hey|i|and|thanks|thx)\b|\b(?:you|u|me|i)\b/i
function own(s) {
  const whole = s.trim(), first = whole.split('\n')[0].slice(0, 500), last = whole.split(/\n\s*\n/).at(-1).trim()
  const said = last !== whole && !last.includes('\n') && last.length <= 300 && (TO_ME.test(last) ? /\?\s*$/.test(last) || ABOUT.test(last) : !JOB.test(first) && (QUESTION.test(last) || (ABOUT.test(last) && READS.test(last))))
  return [first, said ? last : '']
}
// Whether the long text is only there to be read.
function reading(text) {
  const said = own(text).flatMap((l) => l.split(/(?<=[.!?])\s+/)).filter(Boolean), asks = said.filter((l) => QUESTION.test(l)), rest = said.filter((l) => !QUESTION.test(l)).join('\n')
  return !ROLE.test(said[0] || '') && !DOES.test(rest) && (asks.length > 0 || READS.test(rest) || OTHER.test(rest))
}
// The sentence without its bullet, its time and the name of the speaker, when it is an order.
function order(sentence, chat) {
  const s = sentence.replace(LEAD, '').replace(SPEAKER, '').replace(LEAD, '').trim(), verbs = chat ? MAKES : `(?:${MAKES}|${HANDS})`
  if (s.length < 8 || s.length > 1500 || QUOTED.test(s) || PROGRAM.test(s) || RULE.test(s)) return ''
  return FIRST(verbs).test(s) || AFTER(verbs).test(s) || (BIDS.test(s) && AND(verbs).test(s)) || YOU.test(s) || THING.test(s) || (!chat && NEED.test(s)) ? s.replace(/(^|[,;]\s+|\b(?:and|then|please|must|should)\s+)hand in\b/iu, '$1submit') : ''
}
// The orders between the start and the end of a long text, one below the other. With "all" also those in its start and its end.
function orders(ask, all = false) {
  const text = String(ask || '').slice(0, MOST)
  if (text.length <= LONG || reading(text)) return []
  const chat = THREAD.test(text), job = own(text).some((l) => JOB.test(l)), out = []
  let at = 0, off = 0, told = false
  for (const row of text.split('\n')) {
    const from = at, loud = from && SHOUTED.exec(row), line = (loud ? row.slice(0, loud.index) : row).trim()
    at += row.length + 1
    const head = from > 0 && line.length <= 140 && /^[#*\s\d.(]*\p{Lu}/u.test(line) && !/[.!?]$/.test(line)
    if (head && START.test(line) && !ANNEX.test(line) && (off < 2 || SURE.test(line))) { off = 0; told = true }
    else if (head && ANNEX.test(line) && !order(line, chat)) off = 2
    else if (head && off < 2 && MATERIAL.test(line) && line.split(/\s+/).length <= 9 && !SAYS.test(line) && !order(line, chat)) off = 1
    if (line && !off && (told || job) && (all || (at > HEAD && from < text.length - TAIL))) for (const s of line.split(/(?<=[.!?;])\s+/)) { const o = order(s, chat); if (o) out.push(o) }
    if (loud) off = 2
  }
  return [...new Set(out)]
}
// What the person asks for: all of a short request, and of a long one their own words and its orders.
const asked = (ask) => { const s = String(ask || '').slice(0, MOST); return s.length <= LONG ? s : [...new Set([...own(s), ...orders(s, true)])].filter(Boolean).join('\n') }
module.exports = { orders, asked, reading, LONG, HEAD, TAIL, MOST }
