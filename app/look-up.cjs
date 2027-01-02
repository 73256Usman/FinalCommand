'use strict'
// Which questions are looked up on the web before the answer. A small model answers a question about the world from
// what it once read, and says an old or made-up value just as calmly as a right one.
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
const WEB = 'This asks about the real world, and what comes to mind may be old or wrong. Look it up first with research_web, action web_search, in a few search words, and do not guess the address of a page. Then say only the names, numbers, dates, prices and rankings that the results show, and name the page they come from. If the results do not show it, say that in one sentence and do not fill the gap from your own mind.'
const CHAIN = 'The answer to this question hangs on several facts that build on each other. Look them up one after the other with research_web, action web_search: first the one that everything else depends on, then the next one with the name that was found. Do not answer before the last one stands in a result, and do not skip one because you think you know it.'
const RISK = 'One wrong step in this can badly hurt somebody, and what comes to mind may be wrong. So the steps come from a page and not from you: search with research_web, action web_search. Here it finds only pages of people who answer for them, and it opens the best one by itself: its text comes with the results. Give its steps as a numbered list in its order, each in one short sentence with its numbers and its warning. Leave out everything else that stands there, and add no step of your own. Behind the list write the name of the page. If that page does not show the steps, open another one of the list with fetch_url. If none does, say that you could not check the steps, and whom to ask.'
// Eight steps that are squeezed into two sentences lose what matters, such as which clamp goes where. A warning does not.
const WARN = ' In the first paragraph give the most important warning of that page, nearly in its own words.'
// Who holds a choking child reads nothing, so here the voice reads every step (hurry in voice/flow.cjs). What comes to mind first is often what must not be done.
const ALARM = ' Somebody may be in danger right now, and whoever helps has no hand free to read. So this time the voice reads the whole answer, and it needs no summary. The first paragraph is two short sentences: one to call emergency services, and one with what the page says must never be done. Then the numbered steps of the page follow at once, each in one short sentence and none of them twice. Fewer than ten are better than a single one that does not stand there. Behind them write only the name of the page.'
// With gas or a fire in the house the call comes after the way out.
const LEAVE = ALARM.replace('one to call emergency services,', 'one to get everybody out at once and to call emergency services from outside,')
// The page of an emergency. "Never do abdominal thrusts unless you are trained" stood above the very steps that tell to do them, in 1 of 13 answers. On the page that is a
// remark in brackets behind its step, and there it stays when it does not begin with a "don't".
const inStep = (page) => page.replace(/\((?:do not|don['’]t|never) ([^()]{0,80}?) unless ([^()]{0,40}\btrain[^()]{0,40})\)/gi, '(Only $1 if $2)')
// 10 of the same 13 did not say that a baby needs other steps, although the page has a list of its own for that, beside the one for everybody else.
// Asked to say above the list as well for whom its steps are, the model left the baby out in 12 of 12 answers: ALARM wants the steps at once.
const INFANT = /\b(?:infants?|bab(?:y|ies)|newborns?)\b/i, ITEM = /^(?:[-•*–]|\d{1,2}[.)])\s/, BABY = 'This page has other steps for a baby. Behind the list say in one sentence what to do with a baby instead.'
const baby = (page, ask) => {
  const heads = page.split('\n').filter((s, i, all) => !ITEM.test(s) && [1, 2, 3].every((n) => ITEM.test(all[i + n] || ''))).map((s) => INFANT.test(s))
  return !INFANT.test(ask) && heads.includes(true) && heads.includes(false) ? BABY : ''
}
const RISKY = 'One wrong step in this can badly hurt somebody. Take the answer from the page in this chat that shows it, and name the page. If none does, look it up with research_web, action web_search, before you answer. Add no step of your own.'
const AGAIN = 'The person says that your answer before was not right, and nothing in this chat has shown that it was. Do not repeat it and do not change it from your own mind. Look it up now with research_web, action web_search, and answer the question again from what the results show. The question was: '
const POINT = ' What the person wants checked now: '
const NOHOST = '\n\n[This address does not exist. Do not guess another one. Search for the subject with research_web, action web_search.]'
const STRANDED = 'Nothing has been looked up yet, because that page could not be loaded. Search for the subject now with research_web, action web_search, before you answer.'

// The names, years and dates inside a question. The first word of a sentence is written large anyway.
const MONTH = '(?:January|February|March|April|May|June|July|August|September|October|November|December)'
const NAME = new RegExp(`(?<=[\\p{L}\\p{N},;:"'“”’)]\\s["'“‘(]?)(?!(?:I|I'm|I’m|${MONTH})\\b)\\p{Lu}[\\p{L}\\p{N}'’.-]*(?:\\s(?:(?:of|the|de|la|van|von|del|di|and the)\\s)*\\p{Lu}[\\p{L}\\p{N}'’.-]*)*`, 'gu')
const names = (s) => [...new Set((String(s).match(NAME) || []).map((w) => w.replace(/['’.]s?$/, '')))]
const years = (s) => [...new Set(String(s).match(/\b(?:1\d|20)\d\d(?:s\b)?/g) || [])]
const LINK = /\b(?:who|whom|whose|which|that|when|where)\b|\bof (?:the|an?|his|her|their|its|this|that)\b/gi
// "World No. 1", "Dr. Smith" and "the U.S. Navy" do not end a sentence. "He works at Acme Inc. What does it make?" does, and the word behind it shows that.
const TITLE = /(?<!\p{L})(?:Mr|Mrs|Ms|Dr|Prof|Mt|Gen|Sen|Gov|Rev|Capt|Sgt|Lt|vs)\.$/iu, NUMBER = /(?<!\p{L})(?:No|Nos|Fig|Vol|Eq|Ch|Art|Sec)\.$/
// "George W. Bush", "J. K. Rowling" and "the St. Louis Zoo" go on. "We use plan B. Anna agreed" and "I live on Main St. Parking is bad" do not.
const SHORT = [/(?:^|(?<!\p{L})\p{Lu}[\p{L}'’-]+\s+|\p{Lu}\.\s?)["“(]?\p{Lu}\.$/u, /(?:^\s*\p{L}+\s+|(?<![\p{L}'’-])\p{Ll}[\p{L}'’-]*\s+|^)St\.$/u, /(?<!\p{L})(?:Jr|Sr)\.$/u]
const BEGINS = /^["“(]?(?:What|Who|Whom|Whose|Which|When|Where|Why|How|The|This|That|These|Those|It|Its|He|She|They|We|I|You|In|On|At|Is|Are|Was|Were|Did|Do|Does|Has|Have|Had|Can|Could|A|An|And|But|So|If|My|Our|His|Her|Their|Then|There|After|Before|As|For|From|By|To|Please|Tell|Name)\b/
const goesOn = (front, next) => TITLE.test(front) || (NUMBER.test(front) && /^\d/.test(next)) || (SHORT.some((r) => r.test(front)) && !BEGINS.test(next))
// "who is that song about, and where is he from? then the mayor of ..., who is the mayor married to": typed in a hurry, the next question begins small.
const NEXT = '(?:then|and|also|so|who|whom|whose|what|which|when|where|why|how)\\b'
const SPLIT = new RegExp(`(?<=[.?!]["”)]?)\\s+(?=["“(]?[\\p{Lu}\\p{N}])|(?<=\\?["”)]?)\\s+(?=${NEXT})|\\n+`, 'gu')
function parts(text) {
  const s = String(text).trim(), out = []
  let from = 0
  for (const m of s.matchAll(SPLIT)) {
    const end = m.index + m[0].length
    if (!m[0].includes('\n') && goesOn(s.slice(Math.max(from, m.index - 60), m.index), s.slice(end, end + 12))) continue
    out.push(s.slice(from, m.index))
    from = end
  }
  return [...out, s.slice(from)].filter((x) => /\p{L}/u.test(x))
}
const asks = (s) => /\?["”)]?\s*$/.test(s.trim())
// Without the question mark it still asks where a part of the sentence begins with the word that asks, and no full stop ends it.
const wonders = (s) => asks(s) || (!/[.!:;]["”)]?\s*$/.test(s) && /(?:^|[?,]\s)\W*(?:(?:and|so|then|now|also|please|ok|hey)\s+)*(?:(?:in|at|on|for|from|of|to|by)\s+)?(?:who|whom|whose|which|what|when|where|how (?:old|long|many|much|tall|far|big|large|high|deep))\b/i.test(s))
// The last question of a message. One that begins small, or asks behind "Then", goes on with the question before it ("that country"), so both count as one.
const SMALL = new RegExp(`^${NEXT}`)
function final(list) {
  let i = list.length - 1
  while (i > 0 && asks(list[i - 1]) && (SMALL.test(list[i]) || (/^Then\b/.test(list[i]) && wonders(list[i])))) i--
  return list.slice(Math.max(i, 0)).join(' ')
}
// "the us" is the country, and in "not like us" and "among us" somebody names a song and a game. "Who told us", "the last of us to leave" and "people not like us" stay
// words about the person.
const ABROAD = /\bU\.?S\b\.?(?!\w)/g, THE_US = /(?<=\bthe )us\b/g
const TITLE_US = /(?<=(?<!\b(?:am|is|are|was|were|be|been|people|persons?|someone|anyone|those|others?|they|who|and|but) )\bnot like) us\b|(?<=\bthe last of) us\b(?! (?:to|who|that|leaves?|left|arrived?|goes|go|went|gets?|got|pays?|paid|finish(?:es|ed)?|in|at|on|here)\b)|(?<=\b(?:made|makes|created|developed|published|designed|released|invented|did|does|play|plays|game|of|about) among) us\b/gi
const abroad = (s) => s.replace(ABROAD, 'USA').replace(THE_US, 'usa').replace(TITLE_US, '')
// "There is a novel that was published in 2010. ... Which city was its author living in?", "Name of the landmark based on the following details": several clues
// to one public thing that is not named, often a page of them and without a question mark. An account of the person names its people or says "my" and "our".
const THING = 'novels?|books?|poems?|plays?|films?|movies?|documentar(?:y|ies)|series|shows?|songs?|albums?|symphon(?:y|ies)|operas?|paintings?|sculptures?|statues?|monuments?|landmarks?|museums?|galler(?:y|ies)|buildings?|bridges?|towers?|castles?|church(?:es)?|cathedrals?|temples?|stadiums?|airports?|libraries|library|parks?|cit(?:y|ies)|towns?|villages?|islands?|mountains?|rivers?|lakes?|countr(?:y|ies)|universit(?:y|ies)|colleges?|authors?|writers?|novelists?|poets?|singers?|bands?|musicians?|composers?|artists?|painters?|sculptors?|architects?|actors?|actress(?:es)?|directors?|scientists?|physicists?|chemists?|mathematicians?|inventors?|explorers?|athletes?|footballers?|wrestlers?|politicians?|battles?|festivals?|species'
const EVENT = /\b(?:published|released|founded|established|incorporated|born|built|erected|constructed|opened|unveiled|premiered|awarded|nominated|discovered|invented|composed|directed|renamed|inaugurated|graduated|recorded|completed|sculpted|painted|launched|won|died)\b/gi
const ERA = /\b(?:1\d|20)\d\d(?:s\b)?|\b\d{1,2}(?:st|nd|rd|th)[ -]century\b/gi
const PERSONAL = /\b(?:my|mine|our|ours|us|we|colleagues?|clients?|customers?|invoices?|landlord|neighbou?rs?|boss|tenants?|patients?|suppose|imagine|assume|pretend|i (?:have|had|own|run|work|live|need|want|bought|sold|wrote|founded|made))\b/i
const PREFACE = /^\W*(?:i['’]?m|i am|we['’]?re|we are) (?:putting together|writing|preparing|working on|compiling|making|doing|researching)\b[^.?!:]*[.:]\s+/i
const HIDDEN = new RegExp(`\\bname (?:of )?(?:the|an?) (?:[\\p{L}'’-]+ ){0,3}?(?:${THING})\\b|\\ban? (?:[\\p{L}'’-]+ ){0,3}?(?:${THING}),? (?:that|which|who|whose|where|published|released|unveiled|built|founded|incorporated|based on the following)\\b`, 'iu')
// What stands in a picture or in the message itself is not looked for on the web.
const HERE = /\b(?:pictures?|photos?|images?|screenshots?|attached|sign say|bug|class|variable|field|guess what|a second|the (?:first|second|other) one)\b/i
const MAKER = /\b(?:creator|inventor|author|founder|developer|composer|director|designer|architect)s? of (?:the )?\p{Lu}/u
// "It sold 300 tickets a day at 5 euros each. How much more ..." is a sum with its own numbers, and "Write a story about a novel that ..." is no question.
const COUNTS = /\b(?:each|per (?:day|week|month|year|hour|person|piece)|an? (?:day|week|month|hour)|how much|in (?:this|the) (?:sentence|text)|above)\b/i, MAKES = /^\W*(?:please\s+)?(?:write|draft|create|make|build|compose|translate|summari[sz]e|rewrite|proofread|invent)\b/i
const SOUGHT = /^\W*(?:(?:can|could) you\s+|please\s+)*(?:name|identify|find|guess)\b|\b(?:search|look)ing for (?:the )?(?:name|title|identity)\b/i
const WHICH = /^\W*(?:(?:and|so|then|now|please)\s+)*(?:who|whom|whose|which|what|when|where|how|in|on|at|by|from|to|name|identify|tell|can|could|do you know)\b/i
// "This deceased American singer and songwriter who ... How many letters are in his name?" hides its thing behind "this". Prizes and records that the whole world knows count as clues.
const THIS = new RegExp(`\\bthis (?:[\\p{L}'’-]+ ){0,3}?(?:${THING})(?: and [\\p{L}'’-]+)?,? (?:that|which|who|whose|where)\\b`, 'iu')
const WORLD = /\b(?:Guinness (?:World Records?|Book)|Olympics?|Nobel|Grammys?|Academy Awards?|Emmys?|Pulitzer|Booker Prize|World Cup|World Championships?|United Nations|UNESCO)\b/g
// "Who is older, Jack or Jill?" is worked out from the message. "Which film was longer - The Godfather or his film" is about works with a title.
const AGAINST = /\b(?:is older|was longer)\b/i
const TITLED = (last) => /\b(?:films?|movies?|novels?|books?|songs?|albums?|operas?|symphon(?:y|ies)|series)\b/i.test(last) && /\bThe \p{Lu}|\p{Lu}[\p{L}'’-]+ \p{Lu}|["“]\p{Lu}/u.test(last.replace(/^\W*\w+\s/, ''))
// "This individual won a Best Director Award at the 33rd Japan Academy Prize ceremony": a person who is not named, known for something public.
const WHO = '(?:individual|person|man|woman|figure)'
const SOMEONE = new RegExp(`\\bthis (?:[\\p{L}'’-]+ ){0,3}?${WHO},? (?:(?:who|that|has|had|was|is|also|once|both) )*(?:won|directed|composed|invented|discovered|founded|published|released|recorded|awarded|nominated|(?:best |well |widely )?known (?:for|as)|famous for)\\b`, 'iu')
const FAME = /\b(?:awards?|prizes?|medals?|championships?|olympics?|world cup|films?|movies?|novels?|albums?|operas?|symphon(?:y|ies))\b/i
const TITLES = /\p{Lu}[\p{L}'’-]+ \p{Lu}[\p{L}'’-]+/u
// "As of December 31, 2013, the following information is true about an individual: - ...": a list of clues, as a quiz gives it.
const LISTED = new RegExp(`\\bfollowing (?:\\p{L}+ ){0,2}?(?:is|are|was|were|holds?) (?:all )?true (?:about|of|for) an? (?:[\\p{L}'’-]+ ){0,3}?${WHO}\\b`, 'iu')
// Money, health and work of somebody without a name are a private matter all the same, and so is advice about them.
const PRIVATE = /\b(?:salar\w+|incomes?|wages?|tax\w*|insur\w*|pensions?|benefits?|eligib\w*|diagnos\w*|symptoms?|medicat\w*|treatments?|prescri\w*|employees?|applicants?|candidates?|suspects?|should)\b/i
function person(s, last) {
  if (PRIVATE.test(s) || AFFAIRS.test(last)) return false
  if (LISTED.test(s)) return (s.match(ERA) || []).length > 0
  return SOMEONE.test(s) && FAME.test(s) && TITLES.test(s)
}
function clued(ask) {
  const s = String(ask).replace(PREFACE, ' ').trim(), last = parts(s).findLast(asks) || ''
  if (s.length < 120 || PERSONAL.test(s) || COUNTS.test(s) || MAKES.test(s) || HERE.test(s) || (AGAINST.test(s) && !TITLED(last)) || !(WHICH.test(last) || SOUGHT.test(s))) return false
  const events = (s.match(EVENT) || []).length, eras = (s.match(ERA) || []).length
  if (HIDDEN.test(s) && events > 0 && events + eras > 1) return true
  if (THIS.test(s) && events > 0 && events + eras + (s.match(WORLD) || []).length > 1) return true
  if (person(s, last)) return true
  // "Consider the creator of SQLite, who ... In what year was it released, and where did its creator study?"
  return MAKER.test(s) && names(last).length > 0 && last.search(EVENT) >= 0
}
// "When X released Y, how old were A and B?" and "How old was A when B was founded?": two dates have to be found before the answer can be worked out.
const JOINED = /^\W*(?:(?:when|after|before|while)(?! (?:did|do|does|was|were|is|are|will|has|have|had|can|should)\b)|by the time|at the time|in the year)\b[^?]{8,}?,["”'’]?\s+(?:how|who|which|what|where|in (?:what|which))\b|\bhow (?:old|long|many (?:years|months|days))\b[^?]*\b(?:when|before|after|at the time|by the time)\b/iu
// "When Tom arrived, how many apples did Anna have?" is about nobody that is known: a full name, a quoted title or a year has to stand there, and an event.
const AFFAIRS = /\b(?:employ\w*|hired|polic(?:y|ies)|claims?|contracts?|leases?|loans?|salar\w+|inherit\w*|house|accounts?|tickets?|projects?|filed|the (?:company|firm|shop|office|school|club))\b/i
// When something came out or was founded is known to the world. When somebody was born, graduated or won may be a matter of the family.
const SHOWN = /\b(?:published|released|founded|established|unveiled|premiered|launched|invented|discovered)\b|["“]\p{Lu}/u
const joined = (last) => JOINED.test(last) && !AFFAIRS.test(last) && SHOWN.test(last) && names(last).length + years(last).length > 1 && (years(last).length > 0 || /["“]\p{Lu}|\p{Lu}[\p{L}'’-]+ \p{Lu}/u.test(last.replace(/^\W*\w+\s/, ''))) && !/\b(?:if|i|you|my|your|we|our)\b/i.test(last)
// "A potter founded a workshop. What was the name of the workshop?": a thing without a name that the question comes back to.
function riddle(ask) {
  if (clued(ask)) return true
  const list = parts(ask)
  if (list.length < 2 || !list.some(asks)) return false
  return list.some((s, i) => [...s.matchAll(/\ban? (?:\p{Ll}[\p{L}-]* |\p{Lu}[\p{L}-]* ){0,3}?(\p{Ll}{3,})\b/giu)].some((m) => new RegExp(`\\b(?:the|that|this)\\s(?:[\\p{L}-]+\\s){0,2}?${m[1]}\\b`, 'iu').test(list.slice(i + 1).join(' '))))
}
// "Badminton has seen countries dominate. Who is the mayor of the largest city of the country that holds the most titles according to the Guinness World Records?":
// the question says all by itself and asks about something that the whole world knows. What stands before it only leads to it.
// An account of people names them, and then nothing of it goes to the web.
function alone(ask) {
  const list = parts(ask), last = list.at(-1) || '', before = list.slice(0, -1).join(' ').replace(/:\s+\p{Lu}/gu, (m) => m.toLowerCase())
  return asks(last) && !names(before).length && last.search(WORLD) >= 0 && (last.match(LINK) || []).length > 1 && !PERSONAL.test(ask) && !COUNTS.test(ask) && !MAKES.test(ask) && !HERE.test(ask) && !/\b(?:he|she|they|it|his|her|hers|him|their|them|its)\b/i.test(last)
}
// A longer account with a question behind it has its answer in the account. It may be private as well, so it starts no search.
function story(said) {
  const ask = core(said)
  const told = parts(ask).filter((s) => !asks(s) && s.length > 12)
  return (told.length > 1 || told.join(' ').length > 120) && !riddle(ask) && !alone(ask)
}
// "Convert the final figure to centimetres and round up to the nearest 1000. End with one line: Answer: <your answer>" only says how the answer is to be
// given. "Convert it to a PDF" and "write the answer in a letter" are work of their own.
const UNIT = '(?:(?:square|cubic) )?(?:(?:kilo|centi|milli)?met(?:er|re)s?|kilomet(?:er|re)s?|feet|foot|inch(?:es)?|yards?|miles?|[kcm]?m|ft|kilograms?|grams?|kg|pounds?|lbs?|tons?|tonnes?|lit(?:er|re)s?|gallons?|celsius|fahrenheit|kelvin|percent(?:age)?|seconds?|minutes?|hours?|days?|weeks?|months?|years?|dollars?|euros?)'
const RESULT = '(?:(?:the|your|that|this) )?(?:final |exact |end )?(?:answer|figure|result|number|value|total|difference|sum)'
const FORM = new RegExp(`^\\W*(?:(?:then|and|also|finally|please)[, ]+)*(?:(?:convert|express|give|state|report|write|put|show|return)(?: me)? (?:${RESULT}|it)?(?: only)? ?(?:in|to|into|as|with|on)\\b|round(?:ed)?\\b|(?:end|finish|conclude) (?:your (?:answer|reply|response) )?with\\b|(?:reply|respond|answer)(?: only)? (?:with|in|as)\\b|(?:final )?answer ?[:=]\\s*(?:[<[({_.…]|$)|(?:do not|don['’]?t|no) guess|show (?:your|the) (?:work|working|steps)\\b|(?:be|keep it) (?:brief|short|exact|precise|accurate)\\b)`, 'iu')
const TO_UNIT = new RegExp(`${RESULT}|\\b(?:to|in|into) (?:whole |full )?${UNIT}(?![\\p{L}])`, 'iu')
const WORK = /\b(?:draft|create|make|build|compose|send|save|export|translate|e-?mails?|pdf|word document|excel|csv|json|html|files?|tables?|charts?|slides?|letters?|poems?|stor(?:y|ies)|essays?|articles?|an? (?:\p{L}+ )?report|my|our)\b/iu
const form = (s) => s.length < 200 && FORM.test(s) && !WORK.test(s) && (!/^\W*(?:\p{L}+[, ]+)*?(?:convert|express|give|state|report|write|put|show|return)\b/iu.test(s) || TO_UNIT.test(s))
// "Looking this up for a note I'm putting together: what was ...", "Need an accurate fact-check on this (don't guess if it can't be verified): ...": what
// stands before the colon only leads to the question.
const LEAD = /^[^?.!:\n]{0,70}\b(?:look\w*|notes?|question|check\w*|curious|wondering|trivia|quiz|research\w*|verif\w*|guess\w*)\b[^?.!:\n]{0,70}:\s+(?=[^\n]*\?)/i
const shaped = (text) => {
  const s = String(text).trim(), at = s.lastIndexOf('?') + 1, end = at + (/^["”)]+/.exec(s.slice(at))?.[0].length || 0)
  return at && s.slice(end).split(/(?<=[.!])\s+|\n+/).filter((x) => x.trim()).every(form) ? s.slice(0, end) : s
}
// The question without its lead-in and without the lines about the form of the answer. A lead-in that speaks of the person or names somebody stays.
function core(ask) {
  const s = shaped(ask), lead = LEAD.exec(s)?.[0] || ''
  return lead && !PERSONAL.test(lead) && !names(lead).length ? s.slice(lead.length) : s
}
// "If you subtract the year that Obama was sworn in from ..., what number would you get?" means nobody by "you": it is a sum of facts that have to be
// found first. The facts have to be public ones. The ages, wages and birthdays of people nobody knows are not looked for.
const ANYONE = /\b(?:if|when) (?:you|we|one|i) (?:(?:were to|then|also|first) )*(?=(?:subtract|add|multiply|divide|take|combine|deduct|sum)\b)|\b(?:(?:do|would|will|did|should|could|can) )?(?:you|we|one|i) (?:get|have|end up with|arrive at|be left with)\b(?=\W*(?:\?|$|if\b|when\b|by\b))/gi
const REACHED = /\b(?:subtract\w*|minus|multipl\w+|times|divid\w+|add(?:ed|ing)?|plus|deduct\w*|combined?|sum of|difference between)\b/i
const PUBLIC = /\b(?:elevations?|altitudes?|populations?|summits?|mountains?|volcano(?:es)?|rivers?|lakes?|islands?|countr(?:y|ies)|cantons?|provinces?|capitals?|administrative|presidents?|prime ministers?|chancellors?|emperors?|popes?|kings?|queens?|sworn in|inaugurat\w+)\b/i
function worked(ask) {
  const s = abroad(core(ask)), bare = s.replace(ANYONE, ' ')
  return bare !== s && asks(s) && REACHED.test(s) && names(bare).length + years(bare).length > 1 && (PUBLIC.test(bare) || SHOWN.test(bare) || bare.search(WORLD) >= 0) && !PERSONAL.test(bare) && !HERE.test(bare) && !PRIVATE.test(bare) && !AFFAIRS.test(bare) && !problem(s)
}
// "The birthplace of the composer of the anthem of the country that won in 1994" is four questions in one.
function chained(said) {
  const ask = abroad(core(said)), whole = shaped(said)
  if (riddle(ask)) return names(whole).length + years(whole).length > 0
  const last = final(parts(ask)), links = (last.replace(/^\W*(?:(?:in|at|on|for|from|of|to|by)\s+)?\p{L}+/iu, '').match(LINK) || []).length, known = names(whole).length + years(whole).length
  return !story(ask) && wonders(last) && (worked(ask) || joined(last) || (links > 1 && known > 1) || (links > 2 && known > 0))
}
// "Ben has 14 coins worth 22 euros. How many of them are 2 euro coins?": all that is needed stands in the message, also where it says "now".
const DATED = new RegExp(`\\b${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?\\b|\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}|\\b(?:1\\d|20)\\d\\d(?:s\\b)?|\\b\\d+(?:st|nd|rd|th)\\b`, 'g')
const COUNT = /(?<![\p{L}\p{N}.,])\d[\d.,]*(?:\/\d+)?(?!\p{L}|-\d)|\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|dozen|half|quarter|third|double|twice|triple)\b/giu
const WANTS = /\b(?:how (?:many|much|old|long|far|fast)|what (?:is|was|are|were|does|do|did|will)|find|calculate|compute|after how|in how)\b/i
// "A player was the oldest of five and came back after 16 months. What is that nickname?" asks for a name. The numbers in it are clues and nothing
// is worked out from them. An account of the person, and a puzzle that lists its people ("Anna, Ben and Cara sit in a row"), stay as they were.
const ENTITLED = /\b(?:what (?:is|was|are|were)|find)\s+(?:(?!(?:of|in|on|at|for|per|to|by|from|with|and|or)\b)[\p{L}\p{N}'’-]+\s+){0,3}?(?:names?|nicknames?|surnames?|pseudonyms?|titles?|nationality|profession|occupation|birthplace|hometown|city|town|village|country)(?=\s*(?:[?.!,;"”)]|$)|\s+(?:of|that|which|who|where|in|he|she|it|they|the|given|used)\b)/iu
const PEOPLE = /\p{Lu}[\p{L}'’-]+, (?:\p{Lu}[\p{L}'’-]+, )*\p{Lu}[\p{L}'’-]+,? (?:and|or) \p{Lu}/u
const naming = (ask, last) => ENTITLED.test(last) && !WANTS.test(last.replace(ENTITLED, ' ')) && !PERSONAL.test(ask) && !PEOPLE.test(ask) && riddle(ask)
function problem(ask) {
  const bare = String(ask).replace(DATED, ' '), list = parts(bare), last = list.at(-1) || ''
  const cut = Math.max(last.search(WANTS), 0), told = list.slice(0, -1).join(' ') + ' ' + last.slice(0, cut)
  if (naming(ask, last)) return false
  return WANTS.test(last) && (bare.match(COUNT) || []).length > 1 && COUNT.test((COUNT.lastIndex = 0, told)) && /\p{L}{2,}\s+\p{L}{2,}\s+\p{L}*/u.test(told)
}

// "Compare USB4 vs Thunderbolt 4 minimum speed and connector specs": two generations of things that everybody knows, side by side, asked for a
// value that has to be exactly right. Small models mix up the values of one with those of the next and sound sure of it, so this is looked up
// however the model sorted it. Only the names of this list count. "Week 1 vs Week 2 costs", "January and February costs" and "SRV01 vs SRV02
// latency" have the same form, belong to the person, and must not reach a search engine.
const EXACT = /\b(?:specs?|specifications?|speeds?|bandwidth|throughput|(?:data|transfer|refresh|bit) ?rates?|limits?|maximum|minimum|max|min|capacity|capacities|range|resolution|dimensions?|sizes?|weight|wattage|power (?:delivery|draw|consumption)|voltage|frequenc(?:y|ies)|latency|pric(?:e|es|ing)|costs?|fees?|requirements?|connectors?|ports?|battery life|storage|benchmarks?|(?:release|launch) dates?|features?|changes?|improvements?|additions?|what(?:['’]?s| is) new)\b/i
const MADE = /(?<![\p{L}\p{N}-])(?:(?:usb|thunderbolt|hdmi|display ?port|pci(?:-?e| express)|(?:lp|g)?ddr|wi-?fi|bluetooth|sata|iphone|ipad|airpods|galaxy|pixel|playstation|rtx|gtx|ryzen|snapdragon|android|ios|macos|ubuntu|python|node\.?js|java|php|postgres(?:ql)?|mysql|tls|ipv|gpt|claude|llama|qwen|gemini)(?:[ -]?|[ -][a-z])(?!0\d)\d{1,4}(?:\.\d{1,3}){0,2}[a-z]{0,2}|ps ?[1-6]|rx ?\d{3,4}|core i\d|cat ?[5-8][ae]?|windows (?:7|8|10|11)|http\/?[1-3]|[345]g)(?![\p{L}\p{N}]|[._@-][\p{L}\p{N}])/giu
// General words. They say nothing about a person, a firm or a machine of theirs. A search is only forced when every word that is left beside the
// names of the list above is one of these: "latency on FIN-DB01", "cost at Crestline" and "price for patient Miller" have another one.
const GENERAL = /^(?:an?|the|and|or|of|in|on|at|to|by|for|from|with|than|then|between|both|each|vs|versus|is|are|was|were|be|do|does|did|has|have|had|can|could|would|will|should|it|its|he|she|his|her|him|they|them|their|this|that|these|those|there|which|what|whats|when|where|who|whom|how|much|many|you|your|me|tell|give|show|hey|hi|please|pls|compar(?:e|ed|es|ing|ison)|difference|different|differ|better|best|faster|slower|cheaper|bigger|smaller|newer|older|worse|good|more|less|most|main|key|exact|exactly|real|really|actual|actually|official|latest|current|correct|right|again|about|only|also|just|not|no|need|needed|want|know|get|said|gave|make|made|table|side|spec|specification|speed|bandwidth|throughput|data|transfer|refresh|bit|rate|limit|maximum|minimum|max|min|mandatory|required|requirement|capacity|capacitie|range|resolution|dimension|size|length|width|height|depth|weight|wattage|watt|power|delivery|draw|consumption|voltage|volt|frequency|frequencie|latency|price|pricing|cost|fee|connector|port|cable|battery|life|storage|memory|ram|benchmark|performance|feature|support|version|compatibility|charging|camera|screen|display|release|released|launch|launched|date|time|day|month|year|century|number|figure|value|amount|percent|percentage|unit|order|first|last|name|place|city|country|population|distance|area|age|born|died|founded|claim|fact|answer|patent|patented|granted|issued|invented|discovered|built|opened|published|tunnell?ing|certification|certified|gen|pro|plus|ultra|mini|air|lite|pcie|usb|hdmi|wi-?fi|bluetooth|lane|[kmgt]b(?:ps|it)?|[mg]hz|km|mile|kg|pound|dollar|euro)s?$/i
// "Major new features" of two versions. Only for such a comparison: "check the changes" is about the person's own work.
const NEWS = /^(?:major|minor|new|change[sd]?|improvements?|additions?)$/i
const PLAIN = /^\d{1,4}(?:\.\d{1,3}){0,2}%?$/
const words = (s) => (String(s).normalize('NFC').match(/[\p{L}\p{N}][\p{L}\p{N}._@:\/\\'’-]*/gu) || []).map((w) => w.replace(/['’]s$|[^\p{L}\p{N}]+$/gu, ''))
const general = (w) => GENERAL.test(w) || PLAIN.test(w)
function specs(ask) {
  const s = String(ask || '').trim(), made = new Set((s.match(MADE) || []).map((w) => w.toLowerCase().replace(/[\s.-]/g, '')))
  if (!made.size || s.length > 300 || !EXACT.test(s) || !words(s.replace(MADE, ' ')).every((w) => general(w) || NEWS.test(w)) || !/\b(?:vs|versus|compar\w+|differences?\b.{0,30}? between)\b/i.test(s)) return false
  // "Python 3.12 vs 3.13": the second number belongs to the same name.
  return made.size > 1 || /\b(?:vs\.?|versus|and|with|to|against)\s+\d+(?:\.\d+)*\b/i.test(s)
}

// "Get it from the VirusTotal API with my key": no tool here is connected to that service, and results from elsewhere are not its answer.
const API = /\b(?:using|via|through|with|on|from|over|by|call|query|hit|ask)\b[^.?!\n]{0,90}?\b(?:api|endpoint|web ?service)s?\b/i
const KEY = /\b(?:api|access|secret|client|auth)[ _-]?(?:key|token|secret)\b|["“'][\w-]{3,}["”'] (?:api )?(?:key|token)\b|\b(?:key|token) ["“'][\w-]{3,}["”']/i
const OURS = /\b(?:my|our|this|the project(?:['’]s)?|local\w*|own)\s+(?:[\w-]+\s+){0,2}(?:api|endpoint|server|service|app|project|repo\w*|code)\b|\b(?:code|script|function|class|program|app|bug|test|repo\w*|example|docs?|documentation|explain|what is|how (?:do|does|to|can))\b|https?:|\blocalhost\b/i
function foreign(ask, tools = []) {
  if (ask.length > 600 || OURS.test(ask) || !(KEY.test(ask) || (API.test(ask) && names(ask).length))) return ''
  const known = tools.map((t) => (t.function?.name || '') + ' ' + (t.function?.description || '')).join('\n').toLowerCase()
  const service = /\b(?:on|using|via|through|from|with|by)\s+(?:the\s+)?([\p{L}\d][\p{L}\d.-]+)(?=[^.?!\n]{0,40}\b(?:api|endpoint|key|token|["“'])|[^.?!\n]*$)/iu.exec(ask)?.[1] || names(ask)[0] || ''
  if (service && known.includes(service.toLowerCase())) return ''
  return `The request wants something from a service that needs its own access${service ? ` ("${service}")` : ''}. None of your tools is connected to it, and the request does not give the web address that has to be called. Say so in one or two sentences and name what is missing. You may offer another way, but do not take it unasked: a result from somewhere else is not the answer of this service, and a made-up one is a lie.`
}
// "The weather for some coordinates": what is meant is not said, so there is nothing to look up.
const VAGUE = /\b(?:for|of|at|from|in|to|on|with|between|about)\s+(?:some|certain|a certain|a specific|a particular|specific|particular|any)\s+(?:(?!or\b|and\b)[a-z]+\s+)?(coordinates?|locations?|places?|cit(?:y|ies)|countr(?:y|ies)|address(?:es)?|ips?|domains?|hosts?|users?|accounts?|dates?|persons?|people|compan(?:y|ies)|products?|stocks?|urls?|sites?|websites?|numbers?|orders?|customers?|flights?|songs?|books?|movies?|cars?)\s*[.?!]*$/i
function lacks(ask) {
  const m = ask.length < 300 && VAGUE.exec(ask.trim())
  return m && !names(ask).length && !/\d/.test(ask) ? `The request does not say which ${m[1]} it means. Unless this chat already says it, ask for that in one short question and use no tool. Never choose or make up a value yourself.` : ''
}

// What a step of the web brought. A page that could not be loaded and a search without a result show nothing.
const FAILED = /^\s*(?:<[a-z_-]+>\s*)?(?:Error\b|web fetch failed|\{\s*"error"|No (?:results|matches)\b|Fetched \S+ \(HTTP [45]\d\d\))|"results"\s*:\s*\[\s*\]|"status"\s*:\s*[45]\d\d\b|\b(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|WEB_FETCH_\w+)\b/i
const failed = (m) => !text(m).trim() || FAILED.test(text(m).slice(0, 1500))
const step = (messages) => { const by = new Map(messages.flatMap((m) => m.tool_calls || []).map((c) => [c.id, c.function])); return messages.filter((m) => m.role === 'tool').map((m) => ({ m, f: by.get(m.tool_call_id) || {} })) }
// The last step of the chat was a look at this PC, with drives, memory and parts in it. A step after it may have changed them.
const readPc = (messages) => { const s = step(messages).at(-1); return s?.f.name === 'this_pc' && !failed(s.m) && !/"(?:view|action)"\s*:\s*"(?!overview)[^"]/.test(s.f.arguments || '') && !/"name"\s*:\s*"[^"]/.test(s.f.arguments || '') }
const showed = (messages) => messages.some((m) => m.role === 'tool' && !failed(m))
// Something from the web stands in the chat.
const browsed = (messages) => step(messages).some((s) => /^(?:research_web|web_fetch)$/.test(s.f.name) && !failed(s.m))
// The results above are about exactly this question already.
function covered(said, before, missing) {
  const ask = core(said)
  const seen = step(before).filter((s) => !failed(s.m)).map((s) => text(s.m).replace(/"query"\s*:\s*"(?:[^"\\]|\\.)*"/g, '')).join(' ')
  return !!seen && !missing(ask, seen).length
}
const DOUBT = /^\W*(?:(?:wait|hold on|hang on|hmm+|uh+|um+|hey|sorry|but|well)\b[\s,.!…-]*)*(?:(?:no|nope|nah)\b(?![\s,.!…-]+(?:idea|clue)\W*$)(?![\s,.!…-]+(?:but\s+)?(?:problem|worries|thanks?|thx|need|rush|biggie|sweat|more questions?|sorry|i mean\w*|i['’]?m (?:good|fine|ok\w*|done)|that(?:['’]?s| is) (?:all|it|fine|ok\w*|enough))\b[^\d]*$)|wrong|incorrect|false|not (?:true|right|correct)|(?:that|this|it)(?:['’]?s| is)? (?:not|wrong|false|incorrect|outdated|old|bs|bullshit)|are you sure|you sure|really\b(?!\s+(?:cool|nice|good|great|helpful|interesting|funny|awesome|amazing|useful|like|love|appreciate|helped|sorry)\b)|actually\b|(?:please )?(?:double.?)?check (?:it|that|this|again)|you(?:['’]re| are) wrong|look it up|says who|source\b|(?:is|was) (?:that|this|it) (?:really |actually )?(?:right|correct|true|accurate)(?=\s*(?:[?.!]|$))|(?:please )?(?:verify|confirm) (?:it|that|this)(?:\s+(?:please|pls))?\W*$|(?:(?:can|could|would) you )?(?:please |pls )?(?:double|re|cross|fact)[ -]?check(?:\s+(?:please|pls))?\W*$)|\b(?:is|are|was|were|does|do|did|has|have|had|can|could|will)(?:n['’]?t| not)\b|\b(?:dosnt|dosn['’]t|aint|ain['’]t|cannot)\b|\b(?:wrong|incorrect|outdated|made (?:that |it )?up|not (?:true|right|correct))\b/i
// "Wait, double check the minimum PCIe bandwidth that Thunderbolt 4 needs": the message names what to check. It is a doubt where that is
// a fact of the answer before, and not the person's own text, file or sum.
const RECHECK = /^\W*(?:(?:wait|hold on|hang on|hmm+|uh+|um+|hey|sorry|but|well|ok(?:ay)?|so|actually)\b[\s,.!…-]*)*(?:(?:can|could|would) you\s+)?(?:please\s+|pls\s+)?(?:double|re|cross|fact)[ -]?check\b[\s,:]*(?:that\s+|if\s+|whether\s+)?(.*)$/isu
// "Hold on, verify the ...": after such a word a plain "check" or "verify" is about the answer before as well.
const HALT = /^\W*(?:wait|hold on|hang on)\b[\s,.!…-]*(?:(?:can|could|would) you\s+)?(?:please\s+|pls\s+)?(?:verify|confirm|check|make sure of)\b[\s,:]*(?:that\s+|if\s+|whether\s+)?(.*)$/isu
const MINE = /\b(?:my|our|this|these|attached|files?|folders?|code|scripts?|essays?|e-?mails?|letters?|drafts?|documents?|sheets?|spelling|grammar|typos?|math|calculations?|totals?|sums?|logs?|tests?|builds?|installation|settings?|output)\b/i
function named(ask) {
  const line = String(ask || '').trim(), what = line.length <= 300 ? ((RECHECK.exec(line) || HALT.exec(line))?.[1] || '').replace(/(?:[\s,]+(?:please|pls|for me|again|thanks|thx))*[\s.?!]*$/i, '') : ''
  return what.split(/\s+/).length > 1 && !MINE.test(what) ? what : ''
}
const asked = (before) => before.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(text(m)))
// Is each word of it a general one or one of these texts? In small letters nobody can tell a name from another word.
function within(what, texts, numbers) {
  const pieces = (w) => w.split(/[^\p{L}\p{N}]+/u).filter(Boolean), root = (w) => w.toLowerCase().replace(/(?<=\p{L}{3})s$/u, '')
  const said = new Set(texts.flatMap(words).flatMap((w) => [w, ...pieces(w)]).map(root)), known = (w) => GENERAL.test(w) || (numbers && PLAIN.test(w)) || said.has(root(w))
  return words(what).every((w) => known(w) || (/\p{L}/u.test(w) && pieces(w).every(known)))
}
// What of the message may go to a search engine: only general words and those of the question before, which is searched for anyway. "Double check the
// metformin dose for Anna Schulz" has words of the person, also where the answer had repeated them from a file, a picture or a memory.
function checks(ask, before = []) {
  const what = named(ask), at = asked(before)
  return what && at >= 0 && within(what, [text(before[at])]) ? what : ''
}
// "Actually what is the capital of Chile" is a new question. "Actually where did you get that from" is a doubt.
const moved = (ask) => /^\W*(?:(?:wait|hold on|hang on|hmm+|uh+|um+|hey|sorry|but|well)\b[\s,.!…-]*)*actually\W+(?:what|who|when|where|which|why|how|tell|show|give|do you|let|can|could|i (?:want|need|have|meant?)|my|never)\w*\b/i.test(ask) && !/\d|\b(?:that|source|right|true|(?<!\b(?:can|could|would) )you)\b/i.test(ask)
// The question before this message, where its answer came from the model's own mind and the person now doubts it. The message says so, or it names
// only what stands in that question or answer. The search is then for that question, and nothing else of the message goes into it.
function doubted(ask, before) {
  const at = asked(before), answers = at < 0 ? [] : before.slice(at + 1).filter((m) => m.role === 'assistant').map(text), what = named(ask)
  if (ask.length > 300 || !answers.some((t) => t.trim()) || showed(before.slice(at + 1))) return ''
  return (DOUBT.test(ask) && !moved(ask)) || (what && within(what, [text(before[at]), ...answers], true)) ? text(before[at]).trim().slice(0, 600) : ''
}
// The model guessed the address of a page, the page is not there, and nothing was searched for yet.
function stranded(ask, steps) {
  const list = step(steps)
  if (!list.length || list.length > 3 || steps.at(-1)?.role !== 'tool') return false
  const page = (f) => f.name === 'web_fetch' || (f.name === 'research_web' && /"action"\s*:\s*"fetch_url"/.test(f.arguments || ''))
  if (!list.every((s) => (page(s.f) && failed(s.m)) || s.f.name === 'more_tools') || !list.some((s) => page(s.f))) return false
  // A page that the person named is not to be replaced by another one.
  return !list.some((s) => { const host = /https?:\/\/(?:www\.)?([^/"\\:?#\s]+)/i.exec(s.f.arguments || '')?.[1]; return host && ask.toLowerCase().includes(host.toLowerCase()) })
}
// An address that does not exist: the hint stands with the error, so the next step does not try the next guess.
function hint(messages, start) {
  for (let i = start + 1; i < messages.length; i++) {
    const m = messages[i]
    if (m.role === 'tool' && typeof m.content === 'string' && m.content.length < 1500 && !m.content.includes(NOHOST) && /\bENOTFOUND\b|could not resolve the host name/i.test(m.content) && /\bweb fetch failed|WebError|WEB_FETCH|fetch/i.test(m.content)) messages[i] = { ...m, content: m.content + NOHOST }
  }
}
module.exports = { WEB, CHAIN, RISK, RISKY, WARN, ALARM, LEAVE, BABY, inStep, baby, AGAIN, POINT, STRANDED, names, years, parts, asks, final, abroad, riddle, clued, core, worked, ANYONE, LEAD, story, chained, problem, specs, foreign, lacks, showed, browsed, readPc, covered, doubted, checks, stranded, hint }
