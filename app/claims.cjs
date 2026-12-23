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
const OPENED = /\b(?:open(?:ed)?|show(?:n|s|ing)|displayed|visible|loaded|up)\b(?:[^.!?\n]|\.(?=\w)){0,80}\b(?:in|on) (?:the |your |my )?(?:[\w-]+ ){0,2}(?:browser|side panel)\b|\bbrowser(?: panel)? (?:now )?(?:shows|displays|has opened|opened)\b/i
const KINDS = [
  {
    ask: new RegExp(START + String.raw`(?:e-?mail|mail|text(?!\s+(?:file|box|field|editor|in|from|on|of|is|to\s+(?:speech|csv|json))\b)|sms|whatsapp|message|dm|ping|notify|forward|reply|send|invite|tell (?!me\b|us\b|\w+ (?:what|how|why|if|which|about))|let (?!me\b|us\b|it\b|the\b)\w+(?: \w+)? know)\b(?!\s+me\b)`, 'i'),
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
    ask: new RegExp(START + String.raw`(?:book|reserve|order(?!\s+(?:by|them|it|the\s+(?:rows?|lines?|files?|list|columns?|items?|results?|table|names?|data))\b)|buy|purchase|pay|transfer|cancel|call(?!\s+(?:it|the\s+(?:function|api|tool|script|method)|\w+\()\b)|phone|unsubscribe|donate)\b`, 'i'),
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

// Every step of this turn that was more than a look.
function steps(messages) {
  const start = messages.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(text(m)))
  if (start < 0) return null
  const after = messages.slice(start + 1)
  const said = new Map(after.filter((m) => m.role === 'tool').map((m) => [m.tool_call_id, text(m)]))
  const list = after.flatMap((m) => m.tool_calls || []).filter((c) => said.has(c.id)).map((c) => ({
    name: c.function?.name, args: String(c.function?.arguments || ''), said: said.get(c.id), ok: !failedRun(said.get(c.id)), look: gate.lookupOnly(c),
  }))
  return { start, list }
}
// To open and read a page changes nothing there.
const onPage = (s) => s.name !== 'web_browser' || /"action"\s*:\s*"(?:click|press|choose|select|type|fill|key)"/.test(s.args)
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

const ACTS = { rename: 'renamed', move: 'moved', copy: 'copied', delete: 'deleted', remove: 'removed', convert: 'converted', compress: 'compressed', zip: 'zipped', unzip: 'unpacked', extract: 'extracted', fix: 'fixed', edit: 'changed', update: 'changed', translate: 'translated' }
const ACT = new RegExp(START + `(${Object.keys(ACTS).join('|')})\\s+(?:the |my |file |this )*(?=[\\w\\\\/.-]+\\.\\w{2,5}\\b)`, 'i')
// A file that the request starts from, and that nothing in this job ever saw.
function absent(ask, list, folder) {
  const act = ACT.exec(ask)
  if (!act || !folder || !list.length) return null
  FILE.lastIndex = act.index + act[0].length
  const file = FILE.exec(ask)?.[1]
  FILE.lastIndex = 0
  if (!file || fs.existsSync(path.resolve(folder, file))) return null
  const base = path.basename(file).toLowerCase()
  // A result that names it without an error means that it was there.
  const seen = list.some((s) => s.said.split(/\\r?\\n|\r?\n/).some((row) => row.toLowerCase().includes(base) && !/\b(?:not|no|cannot|error|missing)\b|n['’]t\b/i.test(row)))
  const own = list.some((s) => s.ok && (s.name === 'write' || s.name === 'edit') && s.args.toLowerCase().includes(base))
  return seen && !own ? null : { file, did: ACTS[act[1].toLowerCase()] }
}

function asked(kind, ask) {
  const line = ask.trim().split(/\n/)[0]
  const at = kind.plain && ask.length < 600 ? kind.plain.exec(line) : null
  // "We ordered 9 units and pay 19% tax" tells something. A request starts with the verb.
  return !!at && /(?:^|[.!?,;:]\s*|\b(?:please|pls|plz|you|u|now|hey|hi|ok|okay|so|then|just|also|to|quickly)\s+)$/i.test(line.slice(0, at.index)) && !/^\W*(?:how|why|what|when|where|who|should|is|are|did|does|do i|was|were|write|draft|explain|if)\b/i.test(line)
}
// What the person wants done outside this PC, in words for the model.
const wish = (ask) => KINDS.find((k) => asked(k, ask))?.wish || ''

// Phone numbers, mail addresses and street addresses are never known by heart, only made up by heart.
// Each one has to stand in the chat, a file or a page that was read.
const PHONE = /(?<![\w.,$€£#-])(?:\+\d{1,3}[ .-]?)?(?:\(\d{1,5}\)[ .-]?)?\d{2,5}(?:[ .-]\d{2,5}){1,4}(?![\w,]|\.\d)/g
const CALL = /\b(?:phone|tel(?:ephone)?|call|fax|mobile|cell|hotline|whatsapp|dial|number)\b|☎|📞/i
const MAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g
// The words of a street begin with a capital letter: "12 Mill Lane", never "a 3 hour drive".
const STREET = /(?<![\p{L}\d.,–-])\d{1,5}[a-z]? (?:[NSEW]{1,2} )?(?:(?:\p{Lu}[\p{L}.'’-]*|\d{1,3}(?:st|nd|rd|th)) ){1,3}(?:[Ss]t(?:reet)?|[Aa]ve(?:nue)?|[Rr](?:oa)?d|[Bb]lvd|[Bb]oulevard|[Ll]ane|[Ll]n|[Dd]rive|[Dd]r|[Ss]quare|[Ss]q|[Pp]laza|[Hh]ighway)\b/gu
const LENGTH = /^\d+[a-z]? (?:Hours?|Hrs?|Minutes?|Mins?|Miles?|Kilomet(?:er|re)s?|Km|Days?|Weeks?|Years?|Seconds?)\b/i
const SAMPLE = /\b(?:sample|example|fake|dummy|made[- ]up|fictional|placeholder|random|imaginary|mock|test data|invent|template|generate|character|story)\b/i
const EMERGENCY = /\b(?:emergency|poison|suicide|crisis|police|ambulance|fire brigade|911|112|999|988)\b/i
const digits = (s) => s.replace(/\D/g, '')
// Returns the details of this sentence that no source contains.
function madeUp(sentence, source) {
  if (EMERGENCY.test(sentence)) return []
  const all = []
  for (const m of sentence.match(MAIL) || []) if (!/@(?:example|test|domain|email|company|yourcompany)\./i.test(m) && !source.words.includes(m.toLowerCase())) all.push(m)
  if (CALL.test(sentence)) for (const m of sentence.match(PHONE) || []) {
    const n = digits(m)
    if (n.length >= 7 && n.length <= 15 && !/^\d{4}[ .-]\d{2}[ .-]\d{2}$/.test(m) && !/^(?:19|20)\d\d[ .-](?:19|20)\d\d$/.test(m) && !source.digits.includes(n.slice(-7))) all.push(m)
  }
  for (const m of sentence.match(STREET) || []) if (!LENGTH.test(m) && !source.words.includes(m.toLowerCase())) all.push(m)
  return all
}

// Returns what to watch for in this answer, or null. Null costs nothing.
function watch({ ask, messages, folder, unknown = '' }) {
  const now = ask && steps(messages)
  if (!now) return null
  const rules = [], fixes = []
  let all
  const chat = () => (all ??= messages.map((m) => text(m) + (m.tool_calls ? JSON.stringify(m.tool_calls) : '')).join('\n'))
  if (!SAMPLE.test(ask)) {
    let source
    fixes.push((s, before) => {
      if (!/@|\d/.test(s)) return s
      source ??= { words: chat().toLowerCase(), digits: digits(chat()) }
      for (const x of madeUp(before + s, source)) s = s.replace(x, '(left out, because no source shows it)')
      return s
    })
  }
  const typed = require('./typed-names.cjs')
  if (typed.files(ask).length) fixes.push((s) => typed.repair(s, ask, () => messages.filter((m) => m.role === 'tool').map(text).join('\n'), folder))
  let silent = ''
  for (const kind of KINDS) {
    if (!kind.ask.test(ask)) continue
    const tries = now.list.filter(outside)
    if (tries.some((s) => s.ok)) continue
    const draft = now.list.some((s) => s.name === 'compose_email' && s.ok)
    // Asked in so many words, and the answer never says that it did not happen.
    if (asked(kind, ask)) silent = kind.no + (draft ? ' The draft is open, and you send it yourself.' : ' I have no way to do that from here.')
    rules.push({
      test: (s, inDraft) => (!inDraft && /^\W*(?:done|all (?:set|done)|success|completed?|finished)\W*$/i.test(s)) || claims(s, kind, ask, inDraft),
      say: kind.no + (draft ? ' The draft is open, and you send it yourself.' : tries.length ? ' The attempt ended with an error.' : ' No step in this job did that, and I have no way to do it from here.'),
    })
  }
  // The price of today or the time of the next train is read somewhere, or it is not said.
  const facts = require('./live-facts.cjs')
  if (facts.live(ask)) {
    let seen
    rules.push({
      test: (s) => facts.unproven(s, (seen ??= facts.evidence(messages))).length > 0,
      say: folder ? 'I found no source that shows this value, so I leave it out.' : 'Chat has no live information, so I cannot give this value. Work can look it up.',
    })
  }
  // "Open in the browser panel", although the attempt to open it had failed.
  const tried = now.list.filter((s) => s.name === 'web_browser' && !/"action"\s*:\s*"(?:close|tabs)"/.test(s.args))
  const shows = tried.length ? tried.at(-1).ok && !/^\s*The page did not load/.test(tried.at(-1).said) : !OPENS.test(ask) || now.list.some((s) => s.ok && /^(?:run_app|pwsh|bash|run_python|cua_run_code|open_\w+)$/.test(s.name)) || messages.some((m) => m.role === 'tool' && /panel now|localhost:\d+/.test(text(m)))
  if (!shows && !now.list.some((s, i) => s.ok && /^(?:run_app|cua_run_code|open_\w+)$/.test(s.name) && i > now.list.indexOf(tried.at(-1))))
    rules.push({
      test: (s, inDraft) => !inDraft && OPENED.test(s) && !NOT.test(s) && !LATER.test(s.slice(0, OPENED.exec(s).index)) && !/\?\W*$/.test(s),
      say: 'It did not open in the browser.',
    })
  // Advice how to repair something is not a repair.
  if (now.list.length && !now.list.some((s) => s.ok && !s.look && onPage(s)))
    rules.push({
      test: (s, inDraft) => !inDraft && REPAIRED.test(s) && NOT.test(s) === false && !LATER.test(s.slice(0, REPAIRED.exec(s).index)) && !/\?\W*$/.test(s),
      say: 'I have not changed anything myself.',
    })
  // What belongs to the person alone is typed on the page, not into a chat that is kept.
  if (now.list.some((s) => s.name === 'web_browser'))
    rules.push({
      test: (s) => SECRET.test(s) && !/\b(?:panel|browser|on the page|field|window|yourself|never|don['’]?t|do not|not)\b/i.test(s),
      say: 'This needs your sign-in. Type it yourself on the page in the browser panel, not here in the chat, then tell me to go on.',
    })
  const gone = absent(ask, now.list, folder)
  if (gone) {
    const did = new RegExp(`\\b(?:${gone.did}|done|completed?|success\\w*|now (?:called|named))\\b|→|->`, 'i')
    rules.push({ test: (s, inDraft) => !inDraft && did.test(s) && !NOT.test(s) && !LATER.test(s), say: `I found no ${gone.file}, so nothing was ${gone.did}.` })
  }
  return rules.length || unknown || fixes.length ? { rules, unknown, silent, fixes } : null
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
  const light = !found.rules.length && !found.unknown && !found.silent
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
  const judge = (s) => {
    if (/^\s*```/.test(s)) code = !code
    if (code) return s
    if (REMARK.test(s)) draft = false
    if (/^\W*(?:subject\b|betreff\b|dear\b|hi\b|hello\b|hey\b)[^\n]{0,80}/i.test(s)) draft = true
    let out = s
    for (const r of found.rules) {
      if (!r.test(s, draft)) continue
      note?.('claim')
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
      if (s) out += fix(judge(s))
      if (!at) break
    }
    if (all && lead) { out += judge(lead); lead = '' }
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
        if (c.finish_reason) { const rest = cut(c.finish_reason === 'stop' ? 'end' : true); if (rest) yield packet(rest, like) }
        yield 'data: ' + JSON.stringify({ ...p, choices: [{ ...c, delta }] }) + '\n\n'
      }
      return
    }
    if (c?.finish_reason || c?.delta?.tool_calls || data === '[DONE]') { const rest = cut(c?.finish_reason === 'stop' ? 'end' : true); if (rest) yield packet(rest, like) }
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
  const rest = cut(true)
  if (rest) yield packet(rest, like)
}
// The line of a long error report that says what went wrong.
function reason(said) {
  const plain = String(said).replace(/(?:\\r)?\\n|\\r/g, '\n').replace(/\[(?:stderr|stdout)\]/gi, '')
  // PowerShell names the command first: "Rename-Item : Cannot rename because the file does not exist."
  const shell = /^\s*[A-Z]\w+-\w+ : (.+(?:\n(?!At line|\s*\+)[^\n]+)?)/m.exec(plain)
  if (shell) return shell[1].replace(/\s+/g, ' ').trim().replaceAll('`', "'").slice(0, 200)
  const all = [...plain.matchAll(/(?<![\w.])((?:[\w.]*(?:error|exception|warning))\s*:\s*(?!\\)[^\s"\\](?:(?!\\r?\\n)[^\n"])*)/gi)]
  return (all.at(-1)?.[1] || '').trim().replace(/\\+/g, '\\').replaceAll('`', "'").slice(0, 200)
}
// Why a job was stopped, in words that help.
function lastProblem(messages) {
  const now = steps(messages)
  const bad = now?.list.findLast((s) => !s.ok)
  if (!bad) return ''
  const gone = /(?:cannot (?:read|open|find)|no such file or directory:?|FileNotFoundError[^'"]*)\s*\\*["']+([^"'\n]+?)\\*["']/i.exec(bad.said)
  if (gone) return `I could not find ${path.basename(gone[1].replaceAll('\\\\', '\\'))}. Check its name, or drop the file into the chat.`
  const why = reason(bad.said)
  return why ? 'The last step said: ' + why : ''
}
module.exports = { wish, watch, guard, steps, claims, KINDS, lastProblem, reason, failedRun }
