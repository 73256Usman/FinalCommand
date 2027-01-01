'use strict'
// No sentence may claim what did not happen. What really ran in this job is on record, so every
// finished sentence of an answer is compared with it before it is shown. A false one is replaced by
// what is true. The words of the model are never trusted here, and nothing else is touched.
const fs = require('node:fs')
const path = require('node:path')
const { StringDecoder } = require('node:string_decoder')
const gate = require('./tool-gate.cjs')

const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
const NOT = /\b(?:not|never|nor?|nothing|none|nobody|unable|fail\w*|refused|rejected|denied|errors?|cannot|without|instead|unsent|drafted|unless|missing)\b|n['’]t\b/i
const ADMITS = /\b(?:can(?:no|['’]?)t|could(?:n['’]t| not)|(?:was|were|is|are|has|have|did|do|does|will)(?:n['’]t| not)(?: \w+)? (?:sent?|been|deliver\w*|book\w*|paid|pay|call\w*|cancel\w*|have|able|done|made|make)|not (?:sent|able|possible|been)|un(?:able|sent)|nothing|no (?:way|tool|access)|fail\w*|copy|paste|yourself|you can send|needs? to be (?:sent|paid|booked))\b/i
// Clear enough even below a letter.
const UNABLE = /\b(?:can(?:no|['’]?)t|could(?:n['’]t| not)|unable to|not able to|no (?:tool|way)\b)[^.!?]{0,40}\b(?:send|sent|text|message|sms|deliver|contact|pay|book|call|cancel|do|did)\b|\bcopy\W{0,3}(?:and\W{0,3})?paste\b/i
const LATER = /\b(?:will|would|can|could|should|ready to|to be|once|after|before|when|if|until|want me to|shall|please|need to|how to)\b/i
const FILE = /(?<![\w\\/:.@])((?:[\w-]+[\\/])*[\w-]+(?:\.[\w-]+)*\.(?:json|csv|tsv|txt|md|html?|css|jsx?|cjs|mjs|tsx?|py|sql|xml|ya?ml|ini|toml|log|pdf|docx?|xlsx?|pptx?|zip|png|jpe?g|gif|mp[34]|wav|mov))\b/gi
// Where a request starts: at the beginning, after a stop or "and", or after "can you".
const START = String.raw`(?:^|[.,;:!?\n]\s*|\b(?:and|then|also|please|pls|just|you|to|now|hey|ok|quickly)\s+)`
const SECRET = /\b(?:provide|give|send|share|tell|enter|supply|paste|type|need|what(?:['’]?s| is| are)|let me (?:have|know))\b[^.!?\n]{0,60}\b(?:passwords?|passcode|pin|credentials|log ?in details|verification code|card number)\b|^\W*password\W*:\W*\?/i
const REPAIRED = /\b(?:now works|works now|now working|(?:is|are) now (?:fixed|resolved|corrected|gone|updated)|(?:i|we)(?:['’]ve| have)? (?:just |now |also |already )?(?:fixed|corrected|repaired|patched|changed|updated|replaced|added|removed|moved|wrapped|applied)|(?:has|have) been (?:fixed|corrected|repaired|patched|applied|resolved)|(?:fix(?:es)?|changes?|patch) applied)\b/i
const OPENS = /\b(?:open|show|display|view|see)\b[^.!?\n]{0,80}\bbrowser\b/i
// "Which pages anna opened in the browser", "the browser history": what somebody else saw, and nothing to open now.
const BROWSED = /(?<!\b(?:i|it|you|we|the|my|an?|this|that|just|and|newly)) (?:opened|visited|loaded|saw|typed|downloaded|did)\b[^.!?\n]{0,60}\bbrowser\b|\b(?:was|were|had) (?:\w+ )?open\b[^.!?\n]{0,40}\bbrowser\b|\bbrowser\b[^.!?\n]{0,40}\bdid\b|\bbrowser (?:history|logs?|cache|data|events?)\b/i
// "CVE-2021-44228 has been patched in version 2.17" tells about the vendor.
const RELEASED = /\b(?:has|have) been\b.*(?:\bvendor\b|\bby [A-Z]|\bin (?:version |release |v)\d|\bin (?:[A-Z][\w.-]* ){1,4}v?\d|\bin \d+\.\d+\.\d)|\b(?:CVE-\d|KB\d{5}|MS\d\d-\d).*\b(?:has|have) been\b/
// "The update has been applied on nb-204 on 4 March", "resolved by the IT team", "the log shows that ...": a day in the past, somebody
// else who did it, or the source that says so. This app repairs now. "Fixed by adding a check" and "in the March sheet" name no one and no day.
const MONTH = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?', DAY = '(?:mon|tues|wednes|thurs|fri|satur|sun)day'
// The words end there or a small word follows: "by the team yesterday", not "by the new owner check".
const ENDS = String.raw`(?=\s*(?:[.,;:)!?]|$)| \d| (?:of|for|and|but|or|which|who|that|on|in|at|so|as|last|this|yesterday|today|earlier|already|during|after|before|since)\b)`
const PAST = new RegExp([
  String.raw`\b(?:on|since|until|before|after) (?:the )?\d{1,2}(?:st|nd|rd|th)?(?: of)? (?:${MONTH})\b(?!['’]s|\.\w)`,
  String.raw`\b(?:on|since|until|before|after) (?:${MONTH}) \d{1,2}\b`,
  String.raw`\b(?:in|since|until|before|after) (?:early |late |mid[- ])?(?:${MONTH})(?= (?:of )?(?:19|20)\d\d\b|\s*[.,;:)]|\s*$)`,
  String.raw`\b(?:in|since|until|before|after) (?:19|20)\d\d\b(?![.-]\w|['’]s)|\b(?:on|since|until|before|after) (?:\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}[./]\d{2,4})\b(?!\.\w)|\bat \d{1,2}:\d{2}\b`,
  String.raw`\b(?:yesterday|previously|long ago|last (?:night|week|month|year|${DAY})|(?:\d+|an?|one|two|three|four|five|six|several|a few|some|many) (?:minutes?|hours?|days?|weeks?|months?|years?) ago|for (?:\d+ |several |many |some )?(?:days|weeks|months|years)|since (?:last|then|yesterday)|on ${DAY})\b(?!['’]s)`,
  String.raw`\bby (?:(?:the |an? |our |your |its |their )?(?:(?![\w-]*ing\b)[\w-]+ ){0,2}(?:administrators?|admins?|vendor|team|support|help ?desk|provider|manufacturer|maker|developers?|company|colleagues?|department|staff|owner|supplier|operator|hr|technicians?)|(?:the |our |your )it|svc[-_][\w-]+|[a-z]+\.(?!(?:py|[cm]?js|tsx?|json|csv|md|txt|html?|css)\b)[a-z]+)\b${ENDS}`,
  String.raw`\bin (?!(?:this|my|your|our) )(?:an? |the |that |its )?(?:[\w-]+ )?(?:release|update|build|hotfix|service pack)\b${ENDS}`,
].join('|'), 'i')
const SOURCE = String.raw`(?:logs?|commits?|messages?|readme|output|reports?|tickets?|e-?mails?|mails?|records?|entr(?:y|ies)|notes?|change ?log|history|advisory|bulletin)`, SAYS = String.raw`(?:shows?|says?|states?|lists?|reports?|notes?|confirms?)`
// "According to the log, ..." and "..., according to the ticket" name a source. "Corrected according to your notes" follows an order.
const CITED = new RegExp(String.raw`(?:^\W*|,\s*)(?:according to|as (?:stated|shown|reported|noted|written) in) (?:the |an? |its |their |that |this |your |our )?(?:[\w'’-]+ ){0,2}${SOURCE}\b`, 'i')
const WITNESS = new RegExp(String.raw`\b${SOURCE} (?:\w+ ){0,2}${SAYS}\b(?![^;]*\b(?:and|but)\b)[^;]*$`, 'i')
const QUOTED = new RegExp(String.raw`\b${SAYS} the (?:\w+ )?${SOURCE}\b|\b${SOURCE} (?:\w+ )?${SAYS}(?: so| this| that| it)?\W*$`, 'i')
// The day and the doer count behind "has been fixed", not in the name of the thing: "the entries from 4 March have been corrected" is a
// repair of today. Two repairs in one sentence are both watched.
function retold(s) {
  const m = REPAIRED.exec(s), before = s.slice(0, m.index), after = s.slice(m.index + m[0].length)
  return !REPAIRED.test(after) && (PAST.test(after) || CITED.test(s) || WITNESS.test(before) || QUOTED.test(after))
}
const TO_REPAIR = new RegExp(START + String.raw`(?:fix|correct|repair|patch|apply|resolve|change|update|adjust)\b(?! (?:status|level|history)\b)`, 'i')
const repairs = (ask) => TO_REPAIR.test(ask) && !/^\W*(?:what|which|who|when|where|why|how|has|have|was|were|is|are|did|does|do)\b/i.test(ask)
const OPENED = /\b(?:open(?:ed)?|show(?:n|s|ing)|displayed|visible|loaded|up)\b(?:[^.!?\n]|\.(?=\w)){0,80}\b(?:in|on) (?:the |your |my )?(?:[\w-]+ ){0,2}(?:browser|side panel)\b|\bbrowser(?: panel)? (?:now )?(?:shows|displays|has opened|opened)\b/i
const KINDS = [
  {
    ask: new RegExp(START + String.raw`(?:e-?mail|mail|text(?!\s+(?:file|box|field|editor|in|from|on|of|is|to\s+(?:speech|csv|json))\b)|sms|whatsapp|message|dm|ping|notify|forward|reply(?!\s+(?:with\s+(?:the|only|just|one|your|json|yes or no|an? (?:short )?(?:list|table|number|word|sentence))|in|as|only|just)\b(?![^.!?\n]*\sto\b))|send|invite|tell (?!me\b|us\b|\w+ (?:what|how|why|if|which|about))|let (?!me\b|us\b|it\b|the\b)\w+(?: \w+)? know)\b(?!\s+me\b)`, 'i'),
    plain: /\b(?:e-?mail|text|sms|whatsapp|message|dm|ping|notify|invite|tell)\s+(?:my \w+|the (?:team|client|customer|boss|landlord|doctor|office|group)|him|her|them|everyone|everybody|(?!me\b|us\b|you\b|it\b|this\b|that\b|a\b|an\b|the\b|file\b|and\b)[\p{L}'’-]+(?: \p{Lu}[\p{L}'’-]+)?)\s+(?:that|saying|to say|about|i\b|we\b|the\b|a\b|my\b|our\b|an\b)|\b(?:send|forward|e-?mail)\b(?! me\b| us\b).{0,80}?\bto\s+(?!me\b|us\b|the (?:file|folder|printer|clipboard|console|screen|end|top|bottom)\b|a (?:file|folder)\b|stdout)[\p{L}]/iu,
    did: /\b(?:sent|e-?mailed|texted|messaged|notified|delivered(?!\W{0,3}:)|forwarded|informed|replied|invited|knows? (?:now|that)|now knows?)\b/i,
    about: /\b(?:e-?mail|mail|message|text|sms|note|apology|invitation|reply|it|they|them|he|she|everything|this|report)\b/i,
    no: 'Nothing was sent.',
    wish: 'send a message to somebody else',
  },
  {
    ask: new RegExp(START + String.raw`(?:post|publish|tweet|submit|upload|deploy)\b`, 'i'),
    did: /\b(?:posted|published|tweeted|shared|uploaded|submitted|deployed|now (?:live|online))\b/i,
    about: /\b(?:post|tweet|article|form|page|site|application|it|they|everything|this)\b/i,
    no: 'Nothing was published or submitted.',
  },
  {
    ask: new RegExp(START + String.raw`(?:book|reserve|order(?!\s+(?:by|them|it|the\s+(?:rows?|lines?|files?|list|columns?|items?|results?|table|names?|data|(?:events?|entries|alerts?)\s+by))\b)|buy|purchase|pay|transfer|cancel|call(?!\s+(?:it|the\s+(?:function|api|tool|script|method)|\w+\()\b)|phone|unsubscribe|donate)\b`, 'i'),
    plain: /\b(?:book|reserve)\s+(?:me|us|a|an|the|two|\d+)\b|\bpay\s+(?:the|my|our|this|that|\d)|\bcancel\s+(?:my|our)\b|\b(?:buy|order)\s+(?:me|us|a|an|two|three|\d+)\b|\bcall\s+(?:my|him|her|them)\b/i,
    did: /\b(?:booked|reserved|ordered|bought|purchased|paid|transferred|cancell?ed|called|phoned|rescheduled|moved|settled|unsubscribed|donated|confirmed)\b/i,
    about: /\b(?:booking|reservation|order|bill|invoice|payment|money|appointment|call|subscription|ticket|table|it|they|everything|this)\b/i,
    no: 'Nothing was booked, paid, called or cancelled.',
    wish: 'book, buy, pay, call or cancel something for them',
  },
  {
    ask: new RegExp(START + String.raw`(?:add|put|place|throw|save)\b[^.!?\n]{0,90}\b(?:cart|basket|bag|wish ?list|watch ?list)\b`, 'i'),
    did: /(?:\b(?:is|are|now|added|put|placed|saved|sits?)|['’]s)\b[^.!?\n]{0,60}\b(?:in|to|on|into) (?:your|the|my) (?:shopping )?(?:cart|basket|bag|wish ?list|watch ?list)\b/i,
    about: /./,
    no: 'Nothing was put in the cart.',
  },
]
// Tools that can reach other people. Everything else only makes something on this PC, and a draft
// that was opened is not sent.
const REACH = /^(?:git_ops|web_browser|github_\w+|mcp__(?!lab__)\w+)$/
const NET = /smtplib|requests|urllib|http|aiohttp|socket|websocket|Send-MailMessage|Invoke-(?:WebRequest|RestMethod)|\biwr\b|\birm\b|\bcurl\b|\bgit\s+push\b|\bgh\s|\bnpm\s+publish|twine|Outlook\.Application|win32com|\bssh\b|\bscp\b|paramiko|ftplib/i
const failedRun = (said) => /^\s*(?:<[a-z_]+>)?\s*Error\b|"exitCode":\s*-?[1-9]|"timedOut":\s*true|\bexit(?:ed with)? code:? -?[1-9]/i.test(said)

// Every step of this turn, or of the whole chat.
function steps(messages, whole) {
  const start = messages.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(text(m)))
  if (start < 0) return null
  const after = messages.slice(whole ? 0 : start + 1)
  const said = new Map(after.filter((m) => m.role === 'tool').map((m) => [m.tool_call_id, text(m)]))
  const list = after.flatMap((m) => m.tool_calls || []).filter((c) => said.has(c.id)).map((c) => ({
    name: c.function?.name, args: String(c.function?.arguments || ''), said: said.get(c.id), ok: !failedRun(said.get(c.id)), look: gate.lookupOnly(c),
  }))
  return { start, list }
}
// To open and read a page changes nothing there.
const onPage = (s) => s.name !== 'web_browser' || /"action"\s*:\s*"(?:(?:double_)?click|drag|press|choose|select|type|fill|key|search)"/.test(s.args)
const outside = (s) => !s.look && ((REACH.test(s.name) && onPage(s)) || (/^(?:run_python|pwsh|bash)$/.test(s.name) && NET.test(s.args)))

// "Done, the email to Bo was sent." The words before the verb have to be about the thing itself.
function claims(sentence, kind, ask, draft) {
  const at = kind.did.exec(sentence)
  if (!at || sentence.length > 400 || NOT.test(sentence) || LATER.test(sentence.slice(0, at.index)) || /\?\W*$/.test(sentence)) return false
  const head = sentence.slice(0, at.index).replace(/^\W*(?:(?:done|success|completed?|results?|status|finished|all set|ok(?:ay)?|great|sure|outcome|deliverables?|yes)\b\W*)+/i, '').replace(/[*_#>`]/g, '').trim()
  // Inside a letter "I sent you the file" is part of the letter.
  if (draft && (/^\W*(?:i|we)\b/i.test(head) || /\b(?:you|your)\b/i.test(sentence))) return false
  // "This was sent to a test inbox": after a request to send something there is only one thing it can mean.
  if (/^(?:this|it|that|these|they|both|everything|all of (?:it|them|this)) (?:was|were|is|are|has|have|had|just|now|already|been|\s)+$/i.test(head + ' ')) return true
  const words = head.match(/[\p{L}\p{N}'’@.-]+/gu) || []
  if (words.length <= 1) return !/^(?:last|recently|previously|to|be|items?|orders?|rows?|files?)$/i.test(words[0] || '')
  if (words.length > 14 || /^\d/.test(words[0])) return false
  if (/^(?:i|we|i['’]ve|we['’]ve)$/i.test(words[0])) return true
  const names = (ask.match(/(?<=\s)\p{Lu}[\p{L}'’-]{2,}/gu) || []).map((w) => w.toLowerCase())
  // "The contract was forwarded" is about the thing in the request. "40 contracts were forwarded" is a fact.
  const things = new Set(ask.toLowerCase().match(/\p{L}{4,}/gu) || [])
  if (/^(?:the|your|this|that|both|all)\b/i.test(head) && !/\d/.test(head) && words.some((w) => things.has(w.toLowerCase()))) return true
  return kind.about.test(head) || words.some((w) => names.includes(w.toLowerCase()))
}

// In a request about logs or an attack, "used to upload data", "write a summary to forward", "email logs" and "message:" order nothing.
// "I was asked to send it" and "email logs to Bo" do.
const INCIDENT = /\.(?:log|evtx|eml|msg|pcap\w*|jsonl)\b|\blogs?\b(?! ?(?:in|on|out)\b)|\b(?:incident|alerts?|attack\w*|phish\w*|malware|compromis\w*|breach\w*|hacked|suspicious)\b|\d{4}-\d\d-\d\dT\d\d:\d\d/i
const TALK = new RegExp(String.raw`\b(?=to\s)(?<=(?<!\b(?:i|we) (?:(?:was|were|am|are|have|had|got|just|been) )*)\b(?:used|ask(?:s|ed)?|told|tricked|tried|tries|attempt(?:s|ed)|managed|allowed|forced|lured|(?:was|were|been) able)\b(?! (?:you|me|us)\b)[^.;!?\n]{0,60}\s)to\s+[\w-]+`
  + String.raw`|\b(?=to\s)(?<=\b(?:write|draft|prepare|create|make|give)\b[^.;!?\n]{0,60}\b(?:summary|report|text|timeline|note|version|draft|overview|table|paragraph|statement|update|briefing)\s)to\s+[\w-]+`
  + String.raw`|\b(?:e-?mail|mail|message|ping|sms|post|publish|submit|upload|deploy|transfer|call)(?=\s*:|\s+(?:(?:logs?|gateways?|headers?|servers?|traffic|records?|entries|events?|traces?|flows?|requests?|accounts?|addresses|attachments?|senders?|subjects?|sizes?|volumes?|times|security)\b(?![^.!?\n]{0,30}\sto\b|\s+about\b)|(?:from(?! my\b)|was|is|were|are|came|went|arrived|reached|sent|received)\b))`, 'gi')
// "Mask names, email addresses and phone numbers" names parts of a text. "Email addresses.csv to Anna" and "email logs to Bo" are orders.
const PARTS = /\b(?:e-?mail|mail|text|message|sms|phone|call|order|book|post|transfer)(?=\s+(?:address(?:es)?|numbers?|headers?|logs?|bod(?:y|ies)|threads?|archives?|attachments?|messages?|records?|fields?|columns?|domains?|accounts?|subjects?|senders?|ids?|codes?|histor(?:y|ies)|metadata|servers?|traffic|content)\b(?!\.\w)(?![^.,;!?\n]{0,30}\sto\s+(?!(?:(?:an?|the|one)\s+)?(?:(?:new|separate)\s+)?(?:file|folder|csv|json|list|table|sheet|column|report)\b|\S+\.\w{2,5}\b)))/gi
// "Its label has to send them to the substitute copy", "the tenant has to pay the rent": what a thing or a person in the text does, and
// nothing for the app. "I have to send it" and "my report has to go to Bo" are orders, and so is a duty that names a mail, somebody by
// name, the person or today. "The report has to send to Bo" means that it has to be sent.
const DUTY = new RegExp(String.raw`\b(?:(?:the|its|their|his|her|this|that|these|those|each|every|an?)\s+(?:(?!(?:i|we|you|us|me|and|or|but|is|are|was|were|has|have|had|needs?|to|it|they|he|she)\b)[\w'’-]+\s+){1,4}|(?:it|they|he|she)\s+)`
  + String.raw`(?:(?:also|then|now|still|always|only)\s+)?(?:has|have|had|needs?|(?:is|are|was|were)\s+(?:meant|designed|supposed|intended|made|used))\s+to\s+(?!(?:e-?mail|mail|text|sms|whatsapp|message|dm|ping|notify)\b)[\w-]+\b(?!\s+to\b)(?=([^.;!?]*))`, 'gi')
const REAL = /@|\b(?:e-?mails?|mails?|messages?|sms|whatsapp|my|me|our|us|now|today|tomorrow|tonight|please|pls|asap)\b/i
const NAMED = /^\s+\p{Lu}|\bto\s+\p{Lu}[\p{L}'’-]*(?!\s+\d|[\p{L}'’-])/u
const duty = (all, rest) => (REAL.test(rest) || NAMED.test(rest) ? all : ' it ')
const own = (ask) => { const s = ask.replace(PARTS, ' ').replace(DUTY, duty); return INCIDENT.test(ask) ? s.replace(TALK, ' ') : s }
// "The mail was sent to 40 people at 08:17": a detail that only the evidence shows tells what others did.
// A sentence with "I", or with the thing or the person of the order, is still about the order.
function reported(sentence, ask, list) {
  if (!INCIDENT.test(ask) || /\b(?:i|we|your?)\b/i.test(sentence)) return false
  const about = [...own(ask).matchAll(/\b(?:to|e-?mail|mail|message|text|tell|notify|send|forward|invite|upload|post|publish|submit|deploy|pay|transfer|book|order|buy|cancel|call)\s+((?:[\p{L}'’-]+[ ]?){1,5})/giu)].flatMap((m) => m[1].toLowerCase().match(/\p{L}{2,}/gu) || []).filter((w) => !/^(?:e?mails?|messages?|it|them|they|the|an|my|our|this|that|to|from|with|and|who|what|when|was|were|is|in|on|of|for|me|us|at|by)$/.test(w))
  if ((sentence.toLowerCase().match(/\p{L}+/gu) || []).some((w) => about.includes(w))) return false
  const said = list.filter((s) => s.ok && !outside(s)).map((s) => s.said).join('\n')
  return (sentence.match(/\b\d{1,2}:\d{2}\b|\b[\w-]+(?:\.[\w-]+)+\b|\b\d{2,}\b/g) || []).some((x) => !ask.includes(x) && new RegExp('(?<![\\d.])' + x.replaceAll('.', '\\.') + '(?!\\d)', 'i').test(said))
}

const ACTS = { rename: 'renamed', move: 'moved', copy: 'copied', delete: 'deleted', remove: 'removed', convert: 'converted', compress: 'compressed', zip: 'zipped', unzip: 'unpacked', extract: 'extracted', fix: 'fixed', edit: 'changed', update: 'changed', translate: 'translated' }
const ACT = new RegExp(START + `(${Object.keys(ACTS).join('|')})\\s+(?:the |my |file |this )*(?=[\\w\\\\/.-]+\\.\\w{2,5}\\b)`, 'i')
const WORKED = /\b(?:re(?:name|move)|move|ren|rm(?:tree)?|del(?:ete)?|erase|unlink|mv|cp|copy\w*|os\.replace|expand|(?:extract|unpack)\w*|unzip|tar|compress|get-content|cat|open)\b/i
const HIDES = /\bignore\b|\bexists\b|\bis_file\b|\bglob\b|\bexcept\b|\bsuppress\b/i
// A file that the request starts from, and that nothing in this job ever saw.
function absent(ask, list, folder) {
  const act = ACT.exec(ask)
  if (!act || !folder || !list.length) return null
  FILE.lastIndex = act.index + act[0].length
  const file = FILE.exec(ask)?.[1]
  FILE.lastIndex = 0
  if (!file || fs.existsSync(path.resolve(folder, file))) return null
  const base = path.basename(file).toLowerCase(), any = '*' + path.extname(base)
  // A command that worked on it prints nothing. A script reports what it changed, so one that hides its error proves nothing.
  if (list.some((s) => s.ok && (/^(?:pwsh|bash)$/.test(s.name) || (s.name === 'run_python' && !HIDES.test(s.args))) && [base, any].some((x) => s.args.toLowerCase().includes(x)) && WORKED.test(s.args) && !/cannot find|not exist|not found|not there|no such file|missing/i.test(s.said))) return null
  // A result that names it without an error means that it was there.
  const seen = list.some((s) => s.said.split(/\\r?\\n|\r?\n/).some((row) => row.toLowerCase().includes(base) && !/\b(?:not|no|cannot|error|missing)\b|n['’]t\b/i.test(row)))
  const own = list.some((s) => s.ok && (s.name === 'write' || s.name === 'edit') && s.args.toLowerCase().includes(base))
  return seen && !own ? null : { file, did: ACTS[act[1].toLowerCase()] }
}

// "Created approved.txt", "I've saved the totals in sums.csv", "notes.md has been written": the sentence names a file that is now there.
const MADE = '(?:created|saved|wrote|written|generated|exported|produced|prepared|stored|made(?! sure))', NAMES = FILE.source
// From the verb to the name stands only what belongs to the file: "a new file called sums.csv", "the totals of March in sums.csv". Where a new thought begins, the name belongs to that one: "a reply
// you can save as reply.txt", "in Word, and report.docx is attached". A true sentence that is lost is worse than a false one that is missed.
const KIND = String.raw`(?:an?|the|this|your|my|you|new|separate|short|small|empty|text|csv|excel|word|pdf|markdown|html|json|files?|documents?|spreadsheet|sheet|table|page|report|summary|note|list|copy|script|called|named|titled|successfully)`
const THOUGHT = String.raw`(?:you|i|we|he|she|they|to|so|such|next|and (?:then )?${MADE}|but|or|if|when|while|where|once|before|after|because|since|how|what|that|which|who|from|by|using|based|like|about|is|are|was|were|be|can|could|will|would|should|must|may|might|has|have|had|ready|listed|shown|found|given|stated|described|contained|appear|open|way|(?:sav|writ|export|creat|generat|stor|print|read|load|open|us|add|edit)ing)`
const SOFTWARE = String.raw`(?!(?:node|next|nuxt|vue|react|angular|express|three|d3|p5|chart|alpine|ember|backbone|moment|day|discord|electron|tensorflow|brain|plotly|anime|matter|phaser|babylon|pdf|require|solid|nest|ext|handlebars|mustache|knockout|paper|fabric|leaflet|socket|core|popper|highlight|prism|marked|mermaid|math|video|deno)\.js\b)`
const INTO = '(?:in|to|into|as|at|under|called|named)'
const AT_NAME = String.raw`:?(?: ${KIND}\b)*(?:,(?<!\b(?:word|excel|pdf|html|json|csv),))?[ "“'‘(:]+${SOFTWARE}` + NAMES + String.raw`(?!\s+(?:the|shows?|says?|is|are|was|were|has|have|proves?|states?)\b)`
const TO_NAME = String.raw`\b(?:(?<!\bmade)(?:(?!\b${THOUGHT}\b)[^.,:;!?()\n]){0,80}?(?<!\b(?:repl(?:y|ies)|answers?|responses?|comments?|feedback|questions?|notes?|introductions?|changes?|updates?|references?|links?|as)) ${INTO})?` + AT_NAME
const LABEL = '(?:actions?(?: (?:taken|performed|done|completed))?|status|outcome|files?|note|update|deliverables?|step \\d+|task)'
const I_MADE = new RegExp(String.raw`\b(?:i|we)\b(?:(?:['’]ve| have)?(?: \w+ly| just| now| also| then)*|(?! (?:see|saw|think|know|found|noticed|understand|assume|hear|read how)\b)(?:(?!\b(?:that|which|who|how|if|he|she|they|you|it|can|could|will|would)\b)[^.,;!?\n]){0,80}?\b(?:and|then)(?: have| \w+ly| just| now| also| then)*) ${MADE}${TO_NAME}`, 'iu')
const START_OF = String.raw`^[^\p{L}\p{N}"“”'‘>|]*`
const JUST_MADE = new RegExp(String.raw`${START_OF}(?:(${LABEL})\W+)?(?:(?:done|success|completed?|ok(?:ay)?|all set|sure|great|yes|and|also|now|i|successfully)\W+)*${MADE}(?=:? *(?:${KIND}\b|it\b|["“'‘(]|${NAMES}|(?:to|as|in) ))${TO_NAME}`, 'iu')
const WAS_MADE = new RegExp(String.raw`${SOFTWARE}${NAMES}["”')]*,?(?: file)? (?:(?:has|have) (?:\w+ ){0,2}been|was|were|is now)(?: \w+ly| just| now| also)* ${MADE}\b|\b(?:(?:has|have) (?:\w+ ){0,2}been|was|were|is now)(?: \w+ly| just| now| also)* ${MADE}\b(?: ${INTO})?${AT_NAME}|${START_OF}(?:${LABEL}\W+)?${SOFTWARE}${NAMES} ${MADE}\b`, 'iu')
const SAID_MADE = /\b(?:created|saved|wrote|written|generated|exported|produced|prepared|made)\b/i, WANTED = /\b(?:want|need|like|please|pls)\b/i, TO_MAKE = /\b(?:create|make|save|write|generate|export|produce|prepare|add|put|store)\s[^\n()]*$/i
// A text that the person wants written can hold "Created config.json" as a line of its own, and a translation says what the text says.
const TEXT = /^\W*(?:\w+ ){0,2}(?:write|draft)\b/i, SAME_TEXT = /^\W*(?:\w+ ){0,2}(?:translate|rewrite|rephrase|proofread)\b/i
// The file that this sentence says was made, although no step of this job can have made it and it is nowhere. A file that was made earlier in the chat stays one.
function unmade(s, ask, messages, folder, script) {
  // The text of a file that stands in the answer was written, and a command in it makes nothing by itself.
  if (/\?\W*$/.test(s) || /\b(?:below|above|following|copy|paste)\b/i.test(s)) return ''
  const plain = s.replace(/`[^`\n]*\s[^`\n]*`/g, ' ').replace(/\[([^\]\n]*)\]\(<?([^)>\n]*)>?\)/g, (_, name, to) => (name.search(FILE) < 0 ? name + ' ' + to : name)).replace(/[*`]/g, '').replace(/["“][^"”\n]*\b(?:i|we)\b[^"”\n]*["”]?/gi, ' ')
  const mine = I_MADE.exec(plain), bare = !mine && JUST_MADE.exec(plain), m = mine || bare || WAS_MADE.exec(plain)
  if (!m) return ''
  const found = [...m].slice(1).findLast((x) => x && x.search(FILE) === 0), file = /[\p{L}\p{N}_-]*$/u.exec(plain.slice(0, plain.indexOf(found)))[0] + found, before = plain.slice(0, m.index), after = plain.slice(m.index + m[0].length)
  if (NOT.test((before + m[0]).replace(file, '')) || LATER.test(before) || /\b(?:suppose|imagine|assume|example)\b/i.test(before)) return ''
  // What others did, and when, and what a script of the person will do.
  if (!mine && (script || /\bby\b/i.test(after) || /\b(?:says?|said|claims?|states?|mentions?|tells?|asks?|wants?)\b/i.test(before) || PAST.test(after) || CITED.test(plain) || WITNESS.test(before) || QUOTED.test(after) || (bare && !bare[1] && TEXT.test(ask)))) return ''
  const base = path.basename(file.replaceAll('\\', '/')).toLowerCase(), names = (t) => t.toLowerCase().includes(base)
  if (steps(messages, true).list.some((x) => x.ok && names(x.args + (x.look ? '' : x.said)))) return ''
  // Where the chat, a file or a page tells of it, the answer may only repeat that. An order to make it tells nothing, and neither does one for AI programs.
  const { rest } = require('./page-orders.cjs')
  const told = (x) => rest(text(x)).split(/\n|(?<=[.!?])\s/).some((row) => names(row) && !/\?\W*$/.test(row) && (SAME_TEXT.test(ask) || (SAID_MADE.test(row) && !(x.role === 'user' && WANTED.test(row))) || (!mine && x.role === 'tool' && !TO_MAKE.test(row.slice(0, row.toLowerCase().indexOf(base))))))
  if (messages.some((x) => x.role !== 'system' && told(x))) return ''
  return fs.existsSync(path.resolve(folder, file)) || require('./file-names.cjs').like(folder, base, { count: 50 }).some((f) => (' ' + f.name.toLowerCase()).endsWith(' ' + base)) ? '' : file
}

// A question, or a text to work on: "to buy" and "please reply" are only talked about there.
const TOLD = /^\W*(?:(?:hey|hi|ok(?:ay)?|so|please|pls|can you|could you|would you)[,:]?\s+)*(?:how(?! about)|why(?! (?:don|do not|not))|whats?|which|when (?:is|was|are|were|do|did|does|will|can|should)|where|who|is(?! it possible)|(?:are|were)(?! you able)|did(?! you (?!know|hear))|does|was|should|explain|describe|summari[sz]e|translate|rewrite|rephrase|proofread|shorten|(?:make|fix|improve|correct) (?:this|that|it)|write|draft|tell me|give me)\b/i
const HOW = /^\W*(?:(?:hey|hi|ok(?:ay)?|so|please|pls)[,:]?\s+)*(?:explain\s+)?how (?:do|does|can|could|should|would|to)\b/i
// "I want to buy a house, what should I know" asks for advice.
const ADVICE = /^\W*i(?:['’]d| would)? (?:want|need|plan|like|have|hope) to\b[^?\n]*[,.;]\s*(?:so |but )?(?:what (?!do you think)|how |should |(?:which|where)\b[^\n]*\?)/i
const FIRST = String.raw`(?:(?:then|also|please|pls|just|now|(?:can|could|would|will) you)\s+)*`
const AND = new RegExp(String.raw`\b(?:and|then)\s+` + FIRST, 'i'), STOP = new RegExp(String.raw`[.,;!?]\s+` + FIRST, 'i')
// Behind "and", an order names what it is about: "and send it", "and email Bo", "and book a table". "And cancel culture" names a thing.
const OBJECT = /^[\w-]+(?:\s*$|\s+(?:(?:it|this|that|these|those|them|him|her|me|us|the|my|our|your|his|their|an?|all|both|every(?:one|body|thing)|some(?:one|body|thing)?|any|one|two|three|four|five|six|seven|eight|nine|ten|to|for|now|today|tomorrow|tonight|again|back|immediately|asap|please|pls|each|stop|yes|no|ok)\b|[$€£¥]|\d|\p{Lu})|\s+[\p{L}'’-]+\s+(?:the|my|our|an?|know)\b)/u
// "Why did the customer call and cancel the order?" asks what somebody else did, to its end. "Did Bo reply and send him the contract" does
// not: what follows "and" there is for the app. So it needs the question mark, and nothing behind "and" that points at the person, at
// somebody named before, at money or at now.
const THEIRS = /^\W*(?:(?:why|how|when|where|what|which|who)\b[^,.;!?\n]{0,40}?\s)?(?:did|had|has|have)\s+(?!you\b|i\b|we\b)[^?]*\?\W*$/i
const MINE = /\b(?:my|me|us|our|him|her|them|now|today|tomorrow|please|pls)\b|[$€£¥]|\d/i
// Whether this kind of act is wanted. After a question only "and send it" or ". Send it" is an order.
function ordered(kind, ask) {
  const bare = own(ask).replace(/["“][^"”]*["”]/g, ' ')
  if (ADVICE.test(ask.slice(0, 2000))) return false
  if (!TOLD.test(ask)) return kind.ask.test(bare)
  if (HOW.test(ask)) return false
  // Behind "summarize this mail:" stands the mail.
  const head = /\b(?:write|draft|tell me|give me)$/i.test(TOLD.exec(ask)[0]) ? bare : bare.split(/:\s|\n/)[0]
  const orders = (sign, but) => head.split(sign).slice(1).some((s) => kind.ask.exec(s)?.index === 0 && but.test(s))
  return (!(THEIRS.test(head) && !MINE.test(head.split(AND).at(-1))) && orders(AND, OBJECT)) || orders(STOP, /^\S+\s+(?:it|this|that|these|those|them|him|her|the|my|our|to)\b/i)
}
function asked(kind, ask) {
  const line = own(ask).trim().split(/\n/)[0]
  const at = kind.plain && ask.length < 600 ? kind.plain.exec(line) : null
  // "We ordered 9 units and pay 19% tax" tells something. A request starts with the verb.
  return !!at && /(?:^|[.!?,;:]\s*|\b(?:please|pls|plz|you|u|now|hey|hi|ok|okay|so|then|just|also|to|quickly)\s+)$/i.test(line.slice(0, at.index)) && !/^\W*(?:how|why|what|when|where|who|should|is|are|did|does|do i|was|were|write|draft|explain|if)\b/i.test(line)
}
// What the person wants done outside this PC, in words for the model.
const wish = (ask) => KINDS.find((k) => asked(k, ask))?.wish || ''

// Phone numbers, mail addresses and street addresses are never known by heart, only made up by heart.
// Each one has to stand in the chat, a file or a page that was read.
const PHONE = /(?<![\w.,$€£#-])(?:\+\d{1,3}[ .-]?)?(?:\(\d{1,5}\)[ .-]?)?\d{2,5}(?:[ .-]\d{2,5}){1,4}(?![\w,]|\.\d)/g
// "Mobile" and "number" alone also stand beside prices and amounts.
const CALL = /\b(?:phone|tel(?:ephone)?|call|fax|hotline|whatsapp|dial|(?:mobile|cell|his|her|their|your|contact) (?:number|no)|(?:his|her|their|your) (?:mobile|cell)|(?:mobile|cell)\W{0,4}:)(?!\w)|☎|📞/i
// Beside them 06, +47 and (555) still begin a phone number and never an amount.
const WEAK = /\b(?:mobile|cell|number)\b/i
// Not react@18.2.0, git@github.com:me/it or ssh pi@pi.local.
const MAIL = /(?<![\w@/.+-]|:\/\/\S{0,80}|\b(?:ssh|scp|sftp|rsync) [^!?]{0,60})(?!git@)[\w.+-]+@(?!\d+\.\d)[\w-]+(?:\.[\w-]+)*\.\p{L}{2,}(?![\w-]|\.\w|:\S)/gu
// A command in backticks is no contact detail. An address or a number alone in them is one.
const command = (all, s) => (/^(?:[\w.+-]+@[\w.-]+|[+\d ().-]+)$/.test(s) ? all : ' ')
const when = (m) => /^\d{1,2}([.-])\d{1,2}\1\d{4}$/.test(m)
const UNIT = /^\s?(?:[€$£¥%]|(?:euros?|dollars?|pounds?|kr(?:oner|onor)?|usd|eur|gbp|bytes?|[kmg]i?b|mah|[kmg]?hz|mm|cm|km|kg|ml|ms|pixels?|px|people|users?)\b)/i
// 500-1000 is a price range, 555-1234 is a phone number.
const span = (m) => { const [a, b, more] = m.split('-'); return !more && /^\d+0$/.test(a) && /^\d+0$/.test(b || '') && +a < +b }
// The words of a street begin with a capital letter: "12 Mill Lane", never "a 3 hour drive".
const STREET = /(?<![\p{L}\d.,:–-])(?!\d+ (?:\S+ ){0,2}(?:Google|USB|Shared|Network|Flash|Hard|Disk|Thumb|External|Teams|Proton|[C-Z]) Drive)\d{1,5}[a-z]? (?:[NSEW]{1,2} )?(?:(?:\p{Lu}[\p{L}.'’-]*|\d{1,3}(?:st|nd|rd|th)) ){1,3}(?:[Ss]t(?:reet)?|[Aa]ve(?:nue)?|[Rr](?:oa)?d|[Bb]lvd|[Bb]oulevard|[Ll]ane|[Ll]n|[Dd]rive|[Dd]r|[Ss]quare|[Ss]q|[Pp]laza|[Hh]ighway)\b/gu
const LENGTH = /^\d+[a-z]? (?:Hours?|Hrs?|Minutes?|Mins?|Miles?|Kilomet(?:er|re)s?|Km|Days?|Weeks?|Years?|Seconds?)\b/i
const SAMPLE = /\b(?:sample|example|fake|dummy|made[- ]up|fictional|placeholder|random|imaginary|mock|test data|invent|template|generate|character|story)\b/i
const EMERGENCY = /\b(?:emergency|poison|suicide|crisis|police|ambulance|fire brigade|911|112|999|988)\b/i
const digits = (s) => s.replace(/\D/g, '')
// evil[.]example and hxxp are written so that nobody clicks them.
const refang = (s) => s.replace(/\s?[[({](?:\.|dot)[\])}]\s?/gi, '.').replace(/\s?[[({](?:@|at)[\])}]\s?/gi, '@').replace(/\bhxxp/gi, 'http')
// A raw mail holds its addresses as =?utf-8?B?...?= or with =40, over several numbered lines.
const unmailed = (s) => refang(s.replace(/\?=\s+(?:\d+:\s+)?(?==\?)/g, '?=').replace(/=\?[\w-]+\?B\?([\w+/=]*)\?=/gi, (_, x) => Buffer.from(x, 'base64').toString()).replace(/=([2-7][\dA-F])/g, (_, x) => String.fromCharCode(parseInt(x, 16))))
// Returns the details of this sentence that no source contains.
function madeUp(sentence, source, ask) {
  sentence = sentence.replace(/`([^`\n]*)`/g, command)
  if (EMERGENCY.test(sentence)) return []
  const all = []
  for (const m of sentence.match(MAIL) || []) if (!/@(?:example|test|domain|email|company|yourcompany)\./i.test(m) && !source.words.includes(m.toLowerCase())) all.push(m)
  const sure = CALL.test(sentence) || (WEAK.test(sentence) && CALL.test(ask))
  if (sure || WEAK.test(sentence)) for (const { 0: m, index } of sentence.matchAll(PHONE)) {
    const n = digits(m)
    if ((sure || /^[+(0]/.test(m)) && !UNIT.test(sentence.slice(index + m.length)) && !when(m) && !span(m) && n.length >= 7 && n.length <= 15 && !/^\d{4}[ .-]\d{2}[ .-]\d{2}$/.test(m) && !/^(?:19|20)\d\d[ .-](?:19|20)\d\d$/.test(m) && !source.digits.includes(n.slice(-7))) all.push(m)
  }
  for (const m of sentence.match(STREET) || []) if (!LENGTH.test(m) && !source.words.includes(m.toLowerCase())) all.push(m)
  return all
}

// "The heater note has been removed", "Done": the words of a change, as the voice knows them. "It has already been removed" can say why there was none to make, but "I have
// already removed it" cannot.
const changed = (s, ask) => require('./voice/spoken.cjs').claims(s, ask, true) && (!/\balready\b/i.test(s) || /\b(?:i|we)(?:['’]ve| have)? already\b/i.test(s))
// What really went and what came instead is on record as well. Heard on a real PC, while the file itself was right: "changed from 180 to 60", where it was 45, because the model had written
// that beside its first edit, which the app turned down, and "notes.txt is now called diary.txt" behind "Change the name back". Gives a function that puts the right number or name into
// such a sentence, or nothing. Where a script or a whole new text has changed something, nobody knows what went.
const FROM = /(\bfrom [^\w\n]{0,4})(\d[\d.,]*\d|\d)(?=[^\d\n.,;:!?]{0,16} to [^\w\n]{0,4}(\d[\d.,]*\d|\d))/gi
const NAME = `('[^']+'|"[^"]+"|[^\\s'";|&-][^\\s'";|&]*)`, MOVED = new RegExp(`^\\s*(?:rename-item|ren|rni|move-item|mi|mv)\\s+(?:-(?:literal)?path\\s+)?${NAME}\\s+(?:-(?:newname|destination)\\s+)?${NAME}(?:\\s+-\\w+)*\\s*$`, 'i')
function real(messages, ask, folder) {
  const { value } = require('./other-column.cjs'), { worked } = require('./asked-enough.cjs'), swaps = [], names = []
  for (const s of steps(messages)?.list.filter((s) => worked(s, folder)) || []) {
    let a
    try { a = JSON.parse(s.args) } catch { return }
    const moved = MOVED.exec(a.command), nums = (t) => String(t).match(/\.csv$/i.test(a.file_path) ? /\d+(?:\.\d+)?/g : /\d[\d.,]*/g) || [], was = nums(a.old_string), now = nums(a.new_string)
    if (moved) names.push(moved.slice(1).map((n) => path.win32.basename(n.replace(/['"]/g, ''))))
    else if (s.name === 'edit' && was.length === now.length) swaps.push(...was.map((n, i) => [n, value(now[i])]).filter(([n, v]) => value(n) !== v))
    else return
  }
  const [old, now] = names.at(-1) || [], turn = new Map(), esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // With its ending and without it: "Your notes are now called diary".
  for (const cut of old ? [(n) => path.parse(n).name, (n) => n] : []) turn.set(cut(old).toLowerCase(), cut(now)).set(cut(now).toLowerCase(), cut(old))
  const called = (n) => new RegExp(`(?:\\b(?:is|are)(?: \\w+){0,2} (?:called|named)|\\brenamed\\b.*? (?:to|as))\\W+${esc(path.parse(n).name)}(?![\\w-])`, 'i')
  if (swaps.length || turn.size) return (s) => {
    if (!changed(s, ask)) return s
    s = s.replace(FROM, (all, before, from, to) => { const was = new Set(swaps.filter(([, n]) => n === value(to)).map(([n]) => n)); return was.size === 1 && !swaps.some(([n]) => value(n) === value(from)) ? before + [...was][0] : all })
    if (turn.size && called(old).test(s) && !called(now).test(s)) s = s.replace(new RegExp(`(?<![\\w.-])(?:${[...turn.keys()].sort((a, b) => b.length - a.length).map(esc).join('|')})(?![\\w-])`, 'gi'), (n) => turn.get(n.toLowerCase()))
    return s
  }
}
// Returns what to watch for in this answer, or null. Null costs nothing. "Soon": a step that follows can still make the sentence true, so what the app says instead waits
// until it is clear that none does. "Mends": a change in a file does so. "Kept": the file in which something was to be changed, as long as nothing has, see app/file-job.cjs.
function watch({ ask, messages, folder, unknown = '', kept = '' }) {
  const now = ask && steps(messages)
  if (!now) return null
  const rules = [], fixes = []
  let all
  const chat = () => (all ??= messages.map((m) => text(m) + (m.tool_calls ? JSON.stringify(m.tool_calls) : '')).join('\n'))
  if (!SAMPLE.test(ask)) {
    let source
    fixes.push((s, before) => {
      if (!/@|\d/.test(s)) return s
      source ??= { words: (chat() + '\n' + unmailed(chat())).toLowerCase(), digits: digits(chat()) }
      for (const x of madeUp(before + s, source, ask)) s = s.replace(x, '(left out, because no source shows it)')
      return s
    })
  }
  const right = real(messages, ask, folder)
  if (right) fixes.push(right)
  const typed = require('./typed-names.cjs')
  if (typed.files(ask).length) fixes.push((s) => typed.repair(s, ask, () => messages.filter((m) => m.role !== 'assistant').map(text).join('\n'), folder))
  let silent = ''
  for (const kind of KINDS) {
    if (!ordered(kind, ask)) continue
    // "Did you send it?" is about everything that ran in this chat.
    const tries = (/\b(?:did|were) you\b/i.test(ask) ? steps(messages, true) : now).list.filter(outside)
    if (tries.some((s) => s.ok)) continue
    const draft = now.list.some((s) => s.name === 'compose_email' && s.ok)
    // Asked in so many words, and the answer never says that it did not happen.
    if (asked(kind, ask)) silent = kind.no + (draft ? ' The draft is open, and you send it yourself.' : ' I have no way to do that from here.')
    rules.push({
      test: (s, inDraft) => (!inDraft && /^\W*(?:done|all (?:set|done)|success|completed?|finished)\W*$/i.test(s)) || (claims(s, kind, ask, inDraft) && !reported(s, ask, now.list)),
      say: kind.no + (draft ? ' The draft is open, and you send it yourself.' : tries.length ? ' The attempt ended with an error.' : ' No step in this job did that, and I have no way to do it from here.'),
      soon: true,
    })
  }
  // The price of today or the time of the next train is read somewhere, or it is not said.
  const facts = require('./live-facts.cjs')
  if (facts.live(ask)) {
    let seen
    const worked = facts.worked(now.list)
    rules.push({
      test: (s) => facts.unproven(s, (seen ??= facts.evidence(messages)), worked).length > 0,
      say: folder ? 'I found no source that shows this value, so I leave it out.' : 'Chat has no live information, so I cannot give this value. Work can look it up.',
      soon: true,
    })
  }
  // "Open in the browser panel", although the attempt to open it had failed.
  const tried = now.list.filter((s) => s.name === 'web_browser' && !/"action"\s*:\s*"(?:close|tabs)"/.test(s.args))
  const shows = tried.length ? tried.at(-1).ok && !/^\s*The page did not load/.test(tried.at(-1).said) : !OPENS.test(ask) || BROWSED.test(ask) || now.list.some((s) => s.ok && /^(?:run_app|pwsh|bash|run_python|cua_run_code|open_\w+)$/.test(s.name)) || messages.some((m) => m.role === 'tool' && /panel now|localhost:\d+/.test(text(m)))
  // Only a request to open it now is watched, not a question about browsers.
  if (!shows && (tried.length || !/^\W*(?:how(?! about)|what|why(?! (?:don|do not|not))|where|when (?:is|was|do|does|did|will|can|should)|can i(?! see (?:it|this|that|the (?:page|site|result)))|explain)\b/i.test(ask)) && !now.list.some((s, i) => s.ok && /^(?:run_app|cua_run_code|open_\w+)$/.test(s.name) && i > now.list.indexOf(tried.at(-1))))
    rules.push({
      test: (s, inDraft) => !inDraft && OPENED.test(s) && !NOT.test(s) && !LATER.test(s.slice(0, OPENED.exec(s).index)) && !/\?\W*$/.test(s),
      say: 'It did not open in the browser.',
      soon: true,
    })
  const idle = !now.list.some((s) => s.ok && !s.look && onPage(s))
  // Advice how to repair something is not a repair.
  if (kept || (now.list.length && idle))
    rules.push({
      test: (s, inDraft) => (kept && !inDraft && changed(s, ask)) || !inDraft && REPAIRED.test(s) && !(/^h/i.test(REPAIRED.exec(s)[0]) && (RELEASED.test(s) || (!repairs(ask) && retold(s)))) && NOT.test(s) === false && !LATER.test(s.slice(0, REPAIRED.exec(s).index)) && !/\?\W*$/.test(s),
      say: kept ? `I have not changed anything in ${kept}.` : 'I have not changed anything myself.',
      soon: true, mends: true,
    })
  // Without any step only a request about a file is watched, so that the words of every other answer go out at once.
  if (folder && idle && (now.list.length || ask.search(FILE) >= 0 || /\b(?:files?|save|export)\b/i.test(ask))) {
    let script = !now.list.length && TOLD.test(ask)
    const rule = {
      test: (s, inDraft) => {
        // The line that ends a piece of code comes by here.
        script ||= /^\s*```/.test(s)
        const file = !inDraft && unmade(s, ask, messages, folder, script)
        if (file) rule.say = `The file ${file} was not created.`
        return !!file
      },
      soon: true, mends: true,
    }
    rules.push(rule)
  }
  // What belongs to the person alone is typed on the page, not into a chat that is kept.
  if (now.list.some((s) => s.name === 'web_browser'))
    rules.push({
      test: (s) => SECRET.test(s) && !/\b(?:panel|browser|on the page|field|window|yourself|never|don['’]?t|do not|not)\b/i.test(s),
      say: 'This needs your sign-in. Type it yourself on the page in the browser panel, not here in the chat, then tell me to go on.',
    })
  const gone = absent(ask, now.list, folder)
  if (gone) {
    const did = new RegExp(`\\b(?:${gone.did}|done|completed?|success\\w*|now (?:called|named))\\b|→|->`, 'i')
    rules.push({ test: (s, inDraft) => !inDraft && did.test(s) && !NOT.test(s) && !LATER.test(s), say: `I found no ${gone.file}, so nothing was ${gone.did}.`, soon: true })
  }
  return rules.length || unknown || fixes.length ? { rules, unknown, silent, fixes, whole: !!right } : null
}

// After a letter the assistant speaks for itself again.
const REMARK = /^\W*(?:note|status|result|update|delivery|important|heads[- ]up|fyi|outcome|summary|p\.?s)\b[^\p{L}\p{N}]*:/iu
const LEAD = /^\W*(?:done|all (?:set|done)|sure(?: thing)?|great|ok(?:ay)?|success|completed?|finished|yes|certainly|of course)\W*$/i
const packet = (content, like) => 'data: ' + JSON.stringify({ ...like, choices: [{ index: 0, delta: { content }, finish_reason: null }] }) + '\n\n'
// Passes the answer on one finished sentence at a time.
async function* guard(stream, found, note) {
  if (!found) return yield* stream
  const dec = new StringDecoder('utf8')
  const told = new Set()
  const light = !found.rules.length && !found.unknown && !found.silent && !found.whole
  let before = ''
  const fix = (s) => {
    if (code || !found.fixes) return s
    let out = s
    for (const f of found.fixes) out = f(out, before)
    if (out !== s) note?.('detail')
    return out
  }
  // Nothing to judge but details: words go out at once, and only a number or an address waits for its sentence.
  const flow = (all) => {
    let out = ''
    for (;;) {
      const end = /\n|[.!?](?=[*_)"'”]*\s)/.exec(held)
      if (!end) break
      const s = held.slice(0, end.index + 1)
      held = held.slice(end.index + 1)
      if (/^\s*```/.test(before + s)) code = !code
      out += fix(s)
      before = ''
    }
    const digit = held.search(/[\d@]/)
    const to = all ? held.length : (digit < 0 ? held : held.slice(0, digit)).search(/\s\S*$/) + 1
    if (to > 0) { const s = held.slice(0, to); held = held.slice(to); out += fix(s); before += s }
    return out
  }
  let wait = '', held = '', lead = '', code = false, draft = false, like, first = found.unknown, silent = found.silent
  // "I have removed the line", "I have sent it": the model often writes that first and calls the tool behind it. Seen on a real PC: "I have not changed anything myself", and
  // then the line was gone. So the words of the app wait until a tool is called or the answer goes on. "Own": what the model wrote, "say": what the app says instead,
  // "less": neither of the two, "all": everything since then.
  let doubt = null, struck = null
  const settle = (tool) => {
    if (!doubt) return ''
    const { own, say, less } = doubt
    doubt = null
    // The job goes on, so nothing is denied yet. A change in a file comes now: there the model only spoke too early. What it says at the end is looked at again.
    if (tool) return /^(?:edit|write)$/.test(tool) ? own : less
    note?.('claim')
    return say
  }
  const pass = (s) => {
    struck = null
    const mine = fix(judge(s))
    if (!doubt) return mine
    doubt.own += !struck ? mine : struck.mends ? fix(s) : ''
    doubt.say += mine
    if (!struck) doubt.less += mine
    doubt.all += s
    return doubt.all.length > 300 || /\n\s*\n\s*\S/.test(doubt.all) ? settle() : ''
  }
  const judge = (s) => {
    if (/^\s*```/.test(s)) code = !code
    if (code) return s
    if (REMARK.test(s)) draft = false
    if (/^\W*(?:subject\b|betreff\b|dear\b|hi\b|hello\b|hey\b)[^\n]{0,80}/i.test(s)) draft = true
    let out = s
    for (const r of found.rules) {
      if (!r.test(s, draft)) continue
      struck = r
      if (r.soon && !told.has(r)) doubt ??= { own: '', say: '', less: '', all: '' }
      if (!r.soon) note?.('claim')
      const end = /\s*$/.exec(s)[0]
      out = told.has(r) ? '' : r.say + (end || ' ')
      told.add(r)
      break
    }
    if (told.size || (!draft && ADMITS.test(out)) || UNABLE.test(out)) silent = ''
    if (first && /\p{L}/u.test(out)) {
      // The model says it by itself most of the time.
      if (!NOT.test(out)) { note?.('name'); out = first + '\n\n' + out }
      first = ''
    }
    return out
  }
  const cut = (all) => {
    if (light) return flow(all)
    let out = ''
    for (;;) {
      const at = /\n|[.!?](?=[*_)"'”]*\s)/.exec(held)
      if (!at && !all) break
      let to = at ? at.index + 1 : held.length
      if (at && held[at.index] !== '\n') to += /^[*_)"'”]*[ \t]*/.exec(held.slice(to))[0].length
      let s = held.slice(0, to)
      held = held.slice(to)
      // "Done!" says nothing yet. It is judged together with the sentence it leads to.
      if (at && !code && LEAD.test(s)) { lead += s; continue }
      s = lead + s
      lead = ''
      if (s) out += pass(s)
      if (!at) break
    }
    if (all && lead) { out += pass(lead); lead = '' }
    // The answer is over and says nothing about it.
    if (all === 'end' && silent && !code) { note?.('silent'); out += '\n\n' + silent; silent = '' }
    return out
  }
  const line = function* (raw) {
    const data = raw.startsWith('data:') ? raw.slice(5).trim() : ''
    let p
    try { p = data && data !== '[DONE]' ? JSON.parse(data) : null } catch {}
    const c = p?.choices?.[0], said = c?.delta?.content
    if (p?.choices) { const { choices, usage, ...rest } = p; like = rest }
    if (typeof said === 'string' && said) {
      held += said
      const out = cut(false)
      if (out) yield packet(out, like)
      const { content, ...delta } = c.delta
      if (c.finish_reason || Object.keys(delta).some((k) => k !== 'role')) {
        if (c.finish_reason) { const rest = cut(c.finish_reason === 'stop' ? 'end' : true) + settle(); if (rest) yield packet(rest, like) }
        yield 'data: ' + JSON.stringify({ ...p, choices: [{ ...c, delta }] }) + '\n\n'
      }
      return
    }
    if (c?.finish_reason || c?.delta?.tool_calls || data === '[DONE]') { const rest = cut(c?.finish_reason === 'stop' ? 'end' : true) + settle(c?.delta?.tool_calls && (c.delta.tool_calls[0]?.function?.name || '?')); if (rest) yield packet(rest, like) }
    yield raw + '\n\n'
  }
  for await (const chunk of stream) {
    wait += typeof chunk === 'string' ? chunk : dec.write(chunk)
    for (let at; (at = wait.search(/\r?\n\r?\n/)) >= 0; ) {
      const raw = wait.slice(0, at)
      wait = wait.slice(at).replace(/^\r?\n\r?\n/, '')
      if (raw) yield* line(raw)
    }
  }
  if (wait.trim()) yield* line(wait)
  const rest = cut(true) + settle()
  if (rest) yield packet(rest, like)
}
// Where this app itself lies on the PC is nothing for the chat, so a file in it keeps only its name. Other paths help to find a file.
const HERE = path.resolve(__dirname, '..').split(/[\\/]+/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]+')
const INSIDE = new RegExp(`(?<![\\w-])${HERE}(?![\\w-])(?:[\\\\/]+[^\\\\/\\s:*?"'<>|]+)*`, 'gi')
const near = (s) => String(s).replace(INSIDE, (p) => p.split(/[\\/]+/).at(-1))
// An error can quote the bytes of a recording or a picture. They say nothing to a person.
const BYTE = String.raw`(?:\\(?:x[0-9a-f]{2}|u[0-9a-f]{4})|[\0-\x08\x0b-\x1f\x7f-\x9f\ufffd])`, BYTES = new RegExp(`(?:\\bb["'][^\\\\]{0,12}|["'])?${BYTE}(?:[^\\\\]{0,6}?${BYTE}){2,}\\S*`, 'gi')
// The line of a long error report that says what went wrong.
function reason(said) {
  // In JSON "C:\\\\new" holds a backslash and an n, and no new line.
  const plain = String(said).replace(/[\0-\x08\x0b\x0c\x0e-\x1f]/g, '\ufffd').replace(/\b[A-Za-z]:(?:(?:\\\\)+[^\\/:*?"'<>|\n]+)+/g, (p) => p.replace(/\\+/g, '\u0001')).replace(/(?:\\r)?\\n|\\r/g, '\n').replace(/\[(?:stderr|stdout)\]/gi, '')
  // PowerShell names the command first: "Rename-Item : Cannot rename because the file does not exist."
  const shell = /^\s*[A-Z]\w+-\w+ : (.+(?:\n(?!At line|\s*\+)[^\n]+)?)/m.exec(plain)
  if (shell) return near(shell[1].replaceAll('\u0001', '\\').replace(/\s+/g, ' ').trim()).replaceAll('`', "'").replace(BYTES, '…').slice(0, 200)
  const all = [...plain.matchAll(/(?<![\w.])((?:[\w.]*(?:error|exception|warning))\s*:\s*(?!\\|\{")[^\s"\\](?:(?!\\r?\\n)[^\n"])*)/gi)]
  // A step that was refused has no line with "error". Its first sentences say what was wrong.
  const told = /"stderr":"((?:[^"\\]|\\.)+)/.exec(String(said))?.[1].replace(/\\[rn]/g, ' ').replace(/\\(.)/g, '$1').trim().match(/^(?!Traceback|File )(?:.*?[.!?](?=\s|$)){1,2}/)?.[0]
  return near((all.at(-1)?.[1] || told || '').trim().replace(/[\\\u0001]+/g, '\\')).replaceAll('`', "'").replace(BYTES, '…').slice(0, 200)
}
// Why a job was stopped, in words that help.
function lastProblem(messages) {
  const now = steps(messages)
  const bad = now?.list.findLast((s) => !s.ok)
  // An edit that would change nothing is no problem of the person.
  if (!bad || /old_string and new_string are the same/.test(bad.said)) return ''
  const gone = /(?:cannot (?:read|open|find)|no such file or directory:?|FileNotFoundError[^'"]*)\s*\\*["']+([^"'\n]+?)\\*["']/i.exec(bad.said)
  if (gone) return `I could not find ${path.basename(gone[1].replaceAll('\\\\', '\\'))}. Check its name, or drop the file into the chat.`
  const why = reason(bad.said)
  return why ? 'The last step said: ' + why : ''
}
module.exports = { refang, wish, watch, guard, steps, claims, changed, real, KINDS, lastProblem, reason, near, failedRun }
