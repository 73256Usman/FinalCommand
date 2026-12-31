'use strict'
// "What do my notes say?" "Take the heater off." In a talk nobody names the file a second time. Seen with the model of the setup: it said that it cannot remove a heater,
// "that would require physical access", and behind "Add milk to my notes" it told that bread was added before it had added any. So the app finds the file that the last
// steps were about, and takes such a request for a change in it where the words fit: what is to go or to change has to stand in it, and a number only takes the place
// of a number. "Set the heater to 20 degrees", "add a timer" and "delete the memory about Priya" are no changes in the notes, and what is in doubt is left to the model.
const fs = require('node:fs'), path = require('node:path'), { every, undotted } = require('./file-place.cjs')
const NICE = /^(?:\W|\b(?:hey|hi|ok|okay|so|now|thanks?(?: you)?|great|good|perfect|nice|cool|al+ ?right|right|fine|got it|i see|hm+|oh|ah|well|wait|actually|no|yes|yeah|sir|alfred)\b)+/i, CLOSE = /(?:\W*\b(?:please|pls|thanks|thank you|sir|alfred)\b)+\W*$/i
// What stands behind such a word is another place: "to my calendar", "out of the drawer", "to Priya's list", "to another list", "in the copy". The file, a part of it, a time
// and what stands in the file are none: "to the list", "to the top", "to the afternoon", and "to the rent" in a budget.
const DAY = '(?:mon|tues|wednes|thurs|fri|satur|sun)days?|mornings?|afternoons?|evenings?|nights?|weekends?|weeks?|months?|years?|days?|hours?|times?|dates?'
const PART = `(?:(?:very|new|old|first|second|third|last|next|same|other|following|coming|early|late|earlier|later|different|better)\\s+)*(?:end|top|bottom|start|beginning|lines?|rows?|columns?|entry|item|${DAY})\\b|(?:very|first|third|last|next|same)\\s+one\\b`, FILE = '(?:(?:very|same|whole|entire)\\s+)*(?:list|file|notes?|document|table|sheet|spreadsheet)\\b'
const place = (by) => new RegExp(`\\b(?:${by})\\s+(?:(?:my|our|your|the|this|that)\\s+(?!${PART}|${FILE})(?=\\p{L})|(?:his|her|their|an?|another)\\s+(?!${PART})(?=\\p{L})|(\\p{L}+['’]s)\\s)`, 'giu'), AWAY = place('in|into|on|onto|to|from|off|out of'), IN = place('in|into|on|onto|from|off|out of'), OF = place('of')
// "In there, take the heater off."
const LEAD = /^(?:in|on|from|to)\s+(?:it|there|them|that)\b[\s,]*/i
// In the folder of a program "remove the login page" is about the program, also behind a look at its list of tasks. And another file can be named: "delete poem.txt".
const PROGRAM = /^(?:\.git|src|package\.json|tsconfig\.json|pyproject\.toml|requirements\.txt|manage\.py|cargo\.toml|go\.mod|pom\.xml|build\.gradle|makefile|cmakelists\.txt|composer\.json|gemfile|.+\.(?:sln|csproj|xcodeproj))$/i
const program = (folder) => { try { return fs.readdirSync(folder).some((f) => PROGRAM.test(f)) } catch { return true } }, NAMED = /[\p{L}\p{N}_)-]\.[a-z]\w{1,4}\b|https?:|\bwww\./iu
// What the app itself has, a setting, the look of something, or a home: none of it is an entry for a file.
const ASIDE = /\b(?:from now on|going forward|in (?:the )?future|for good|default|always|connect(?:or|ion)s?|colou?rs?|themes?|fonts?|background|slides?|decks?|calendar|reminders?|remind|timers?|alarms?|memor(?:y|ies)|chats?|conversation|history|contacts?|playlist|bookmarks?|favou?rites?|account|settings?|volume|brightness|louder|music|songs?|lights?|jokes?|weather|temperature|news|aside)\b/i
// The last request wanted a text in the chat, and "make it shorter" is about that one.
const WRITES = /\b(?:write|draft|compose|rewrite|rephrase|reword|translat\w*|summar\w*|shorten|reply|answer|e-?mails?|messages?|poems?|stor(?:y|ies)|posts?|speech|essay)\b/i
// These say what kind of thing it is, and not which one: "the note about the dentist", "the dentist appointment".
const KIND = /^(?:the|an?|and|for|from|off|out|away|into|onto|under|with|that|this|these|those|its|his|her|our|your|their|my|me|now|please|about|again|too|also|well|back|old|new|other|whole|entire|lines?|rows?|columns?|entry|entries|items?|notes?|lists?|files?|tables?|sheets?|things?|parts?|bits?|points?|words?|text|first|second|third|last|next|ones?|tasks?|todos?|appointments?|sentences?|everything|anything|something|nothing|all|values?|amounts?|numbers?|figures?|prices?|costs?|dates?|days?|times?|months?|two|three|four|five|six|seven|eight|nine|ten|both|few|couple)$/
const IT = /^(?:it|that|this|them|those|these|him|her)(?: (?:one|line|entry|item))?$/i, NUMBER = /\d|\b(?:zero|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty|hundred|thousand|half|double|twice|degrees?)\b/i
const WHEN = '(?:(?:next|this|the)\\s+)?(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|tomorrow|today|tonight|noon|midnight)\\b', TIME = new RegExp(`^${WHEN}`, 'i')
// "Check out the dentist" is a look, and "drop Priya off" a way.
const GONE = '(?:\\s+(?:off|out|away|again|too|as well|also|now|there|(?:from|of|off) (?:it|them|there|the (?:list|file|table))))*$'
const OUT = new RegExp(`^(?:(?:remove|delete|erase|strike|scratch|get rid of|drop(?!.*\\boff$))\\s+(.+?)|(?:take|cross)\\s+(?:(?:off|out|away)\\s+(.+?)|(.+?)\\s+(?:off|out|away))|(?:check|tick)\\s+(?:off\\s+(.+?)|(.+?)\\s+off))${GONE}`, 'i')
// "Remove the last one": the lines of a file have an order, whatever stands in them. And "delete the heater files" is about files.
const PLACED = /^(?:the )?(?:very )?(first|second|third|fourth|fifth|last)(?: (?:line|row|entry|item|note|one|sentence|point|task))$/i, PLACES = { first: 0, second: 1, third: 2, fourth: 3, fifth: 4, last: -1 }, FILES = /\b(?:files?|folders?|director(?:y|ies)|documents?)\b/i
const MOVE = new RegExp(`^(?:(?:move|push|shift|reschedule|postpone|delay)\\s+(.+?)\\s+(?:(?:to|until|before|after|behind|under|above|below|next to)\\s+\\S.*|first|last|up|down|(?:(?:an?|one|two|three|four|five|six|half an|\\d+)\\s+(?:minutes?|hours?|days?|weeks?|months?)\\s+)?(?:earlier|later|back|forward))|mark\\s+(.+?)\\s+(?:as\\s+\\S.*|done|finished|paid)|put\\s+(.+?)\\s+(?:(?:to|on|onto|at|in|into)\\s+(?:(?:the|an?|its|another)\\s+)?(?:(?:very|new|own|separate|same|first|second|third|last|next)\\s+)*(?:top|bottom|end|start|beginning|lines?|rows?|columns?|place|first|second|third|last)\\b.*|(?:on|to)\\s+(?:${WHEN}|the\\s+\\d).*|(?:before|after|behind|under|above|below|next to)\\s+\\S.*|first|last|in(?: again)?|again))$`, 'i')
// "Put the heater back." It is not in the file any more, and the last request has named it.
const BACK = /^(?:put|set|change|bring|turn|switch|move|add)\s+(.+?)\s+back(?:\s+(?:on|in|again|there|(?:on|in|to)\s+(\S.*)))?$/i
const CHANGE = /^(?:change|correct|update|fix|set|adjust|raise|lower|increase|decrease)\s+(.+?)\s+(?:to|into|from(?=\s.*\s(?:to|into)\s))\s+(\S.*)$/i, SWAP = /^(?:replace|swap|exchange)\s+(.+?)\s+(with|for|by)\s+(\S.*)$/i, BY = /^(?:raise|lower|increase|decrease|reduce)\s+(.+?)\s+by\s+(\S.*)$/i
const WAS = /^(?:change|correct|update|fix)\s+(.+?)(?:\s*[,:;]|\s+because|\s+since)\s*(?:it|that|this|he|she|they)(?:['’]s| is| was| are| were| should be)\s+(\S.*)$/i
// "Make it 35", "make the gym in December 35", "make the dentist Friday", but not "make food for 4".
const MAKE = /^make\s+(it|that|this|them|those|these)\s+(\S.*)$/i, MADE = new RegExp(`^make\\s+(?!(?:an?|me|us|some|no|another|sure)\\b)(.+?)(?<!\\b(?:for|to|at|by|on|in|of|about|with|and|or))\\s+(?:(?:on|at)\\s+)?(\\d\\S*(?:\\s*(?:[ap]\\.?m\\.?|euros?|dollars?|bucks|pounds?|percent|o['’]clock|minutes?|hours?|days?|weeks?|months?|pieces?|kilos?|grams?|lit(?:er|re)s?|bottles?|packs?))?|${WHEN}.*)$`, 'i')
// "Set the heater to high" and "change it to German" are about the thing and the talk.
const STATE = /^(?:(?:very )?(?:high|low|medium)|on|off|auto(?:matic)?|eco|max(?:imum)?|min(?:imum)?|silent|vibrate|mute|warm|cool|standby|english|german|spanish|french|italian|portuguese|dutch|polish|russian|turkish|hindi|urdu|punjabi|arabic|chinese|japanese|korean)$/i
const ADD = /^(?:add|append)\s+(?!(?:up|together|me|us|him|her|you)\b)(.+)$/i, SUM = /^\d[\d.,]*\s+(?:and|to|plus|\+)\s+\d|^(?:it|that|this|them|those|these|all|everything|both|the)\b(?:.*\s)?(?:up|together)(?:\s+for\b.*)?$/i
// "Add on to that", "add more detail": the answer is meant.
const TOLD = /^(?:(?:on|onto|to|in|into)\b.*|(?:some |a (?:bit|little|lot) |much )?(?:more |further |extra )?(?:details?|info(?:rmation)?|context|depth|examples?|explanations?))$/i
// "Add a line about the heating", "a row for January".
const LINE = /^(?:(?:an?|another|one(?: more)?|two|the)\s+)?(?:(?:new|last|short|\d+)\s+)?(?:lines?|sentences?|paragraphs?|rows?|columns?|entry|entries|items?|notes?|points?)\b/i
// "To it", "to the list", "at the end".
const INTO = /\b(?:to|on|onto|in|into|at)\s+(?:it|there|them|(?:the|that|this|my|our)\s+(?:very\s+)?(?:copy|list|file|notes?|document|table|sheet|spreadsheet|end|top|bottom|start|beginning))\b/i
// "On the table" is no place in a text, "at the beginning of May" neither, and in "put the plant next to the list on it" the last one counts.
const WHERE = new RegExp(`\\s*${INTO.source.replace('|table|sheet|spreadsheet', '')}(?:\\s+of\\s+(?:it|them|(?:the|that|this|my|our)\\s+(?:list|file|notes?|document))\\b)?(?!\\s+of\\b)`, 'gi')
// "Put milk on it too." Without such a place "put" can be anything: "put the phone down".
const PUT = /^(?:put|write|insert|enter|note|jot|include|log)\s+(?!(?:down|out|up)\b)(.+?)\s+(?:(?:on|in|into|onto|to|at)\s+(?:it|them|there|(?:the|that|this) (?:very )?(?:list|file|table|end|top|bottom|start|beginning)(?: of (?:it|the (?:list|file|table)))?)|there|down there)(?:\s+(?:too|as well|also|again|now))*$/i
// "Write down milk." "Note that the plumber comes on Monday." That is for the notes, when the talk is about them.
const NOTE = /^(?:(?:write|jot|put|note)\s+down|(?:make\s+an?\s+)?note)\s+(?:(?:that|of|saying)\s+)?(?!(?:what|how|why|who|when|where|which|every\w*|all|some\w*|any\w*|my words?)\b)(\S.*)$/i, NOTES = /(?:^|[\s_.-])(?:notes?|todos?|to-?dos?|lists?|tasks?|shopping|grocer(?:y|ies)|ideas?|journal|diary|log)(?=$|[\s_.-])/i
// "Remove the date from the dentist", "take Thursday out": only a part of that line is meant, or it could be. And "all but the dentist" is the other way round.
const SOME = /\s(?:from|off|out of)\s|^(?:(?:the|that|this|his|her|its)\s+)?(?:words?|letters?|names?|numbers?|times?|dates?|days?|prices?|costs?|amounts?|values?|figures?|places?|address(?:es)?)\s/i, DAYS = new RegExp(`^${WHEN}$`, 'i'), REST = /\b(?:but|except|besides|apart|only|rest|else|others?|not|without)\b/i
// "Milk under the heater" is an entry and its place, and "4 PM to the dentist" none.
const NEAR = /\s+((?:right |directly |just )?(?:before|after|behind|under|below|above|beneath|next to)\s+(\S.*))$/i, ONTO = /\s(?:to|onto|into|from)\s+(\S.*)$/i
// "I meant oat milk."
const MEANT = /^(?:i (?:meant|said)|(?:it|that) should (?:be|say|read))\s+(?!(?:no|yes|stop|that|this|it|you|to|for|nothing|something|the (?:other|same)|never)\b)\S/i
// A project can have thousands of files, and the steps of a long job say much. Only a file whose last word stands in such a text is looked for in it: "notes.txt" for "Old notes.txt".
const PIECE = /[\p{L}\p{N}](?:[\p{L}\p{N}_.&+~@#$%!-]*[\p{L}\p{N}])?/gu, ENDS = /\.\w{1,5}$/, FIRST = String.raw`remove|delete|erase|get rid of|drop|strike|scratch|take|cross|check|tick|move|push|shift|reschedule|postpone|delay|mark|put|bring|turn|switch|change|replace|exchange|correct|update|set|raise|lower|increase|decrease|reduce|adjust|swap|fix|make|add|append|write|insert|enter|note|jot`, STARTS = new RegExp(`^(?:${FIRST}|i (?:meant|said)|(?:it|that) should)\\b`, 'i'), NEXT = new RegExp(`\\s*[,;]?\\s+(?:and|then)\\s+(?:(?:then|also|please)\\s+)*(?=(?:${FIRST})\\b)`, 'i')
// What else is wanted behind the change: "and send it to Kim", "and tell me what is left". But "and send the parcel" can be an entry.
const THESE = '(?:it|them|that|this|everything|all|(?:the|my)\\s+(?:(?:whole|new|updated|old)\\s+)?(?:list|file|notes?|document|table|sheet|rest|result|copy))'
const ELSE = new RegExp(`\\s*[,;]?\\s+(?:and|then)\\s+(?:(?:then|also|please|afterwards|now)\\s+)*(?=(?:let (?:me|us) know|say (?:what|how|it)|(?:tell|show|give|read|send|e-?mail|mail|text)\\s+(?:(?:it|them|that|this)\\s+(?:back\\s+)?(?:to\\s+)?)?(?:me|us)|(?:send|e-?mail|mail|text|print|read|show|open|save|rename|copy|export|convert|share|upload|close|sort|count|check|summari[sz]e|translate)\\s+${THESE})\\b)`, 'i')
// "Take the heater off, it's done." The reason behind it is no part of the thing.
const TAKES = /^(?:remove|delete|erase|get rid of|drop|cross|strike|scratch|take|check|tick)\b/i, SINCE = /(?:\s*[,.;!]\s*(?:because\s+|since\s+)?|\s+(?:because|since)\s+)(?:it|that|this|he|she|they|i|we)(?:['’]\w+|\s+(?!(?:mean|meant|said|want|need|should|could|would)\b)\w+)\b(?:(?![.!;?]\s).)*$/i
const reasoned = (s) => { const m = TAKES.test(s) && SINCE.exec(s); return m && !NEXT.test(m[0]) && !ELSE.test(m[0]) ? s.slice(0, m.index).replace(CLOSE, '') : s }
const words = (s) => String(s).normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [], stem = (w) => w.replace(/(?<=...)s$/, '').slice(0, 5)
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
const bare = (said) => { let ask = undotted(String(said || '')).trim(), was; while (was !== ask) { was = ask; ask = ask.replace(NICE, '').replace(CLOSE, '') } return ask }
// "Take the heater off and add milk": two things.
const parts = (say) => say.split(NEXT).map(reasoned)
const wished = (m) => undotted(require('./places.cjs').typed(text(m))).trim()
// "And bread too": without the words around it. "Another one" and "the same for November" only point to something.
const rid = (ask) => ask.replace(/^(?:(?:and|also|plus|now)\s+)+|(?:,?\s+(?:too|as well))*[\s.!]*$/gi, ''), POINTS = /\b(?:same|more|another|others?|ones?|rest)\b/i
// What the edits before it did with the lines, one more or one less, is what is wanted for the bread as well.
function deed(list) {
  const lines = (t) => String(t).split('\n').filter(Boolean), within = (a, b) => a.length < b.length && a.every((l) => b.includes(l))
  const kinds = new Set(list.filter((s) => s.name === 'edit').map((s) => { try { const a = JSON.parse(s.args), old = lines(a.old_string), now = lines(a.new_string); return within(old, now) ? 'add' : within(now, old) ? 'remove' : '' } catch { return '' } }))
  return kinds.size === 1 ? [...kinds][0] : ''
}
/** What the last request that led to steps was, and the one file that those steps were about: { file, wish, wrote, small, did }. "Wrote": its text was changed, and not only its
 * name. "Small": one thing in it was, so "remove that" is about this thing and not about the file. "Did": see deed(). Null where there is none, or more than one. */
function about(before, folder) {
  const { steps } = require('./claims.cjs'), { job, WORDS } = require('./file-job.cjs')
  let past = before, last = steps(past)
  // "Thanks." Behind that the talk is still about the same thing.
  while (last && !last.list.length && !bare(wished(past[last.start]))) { past = past.slice(0, last.start); last = steps(past) }
  const list = last ? last.list.filter((s) => s.ok) : []
  if (!list.length || list.some((s) => /^(?:web_|research_|compose_)/.test(s.name))) return null
  // Its files: a file that was read by its path, and the names in everything else. "Old notes.txt" is no "notes.txt".
  const wish = wished(past[last.start]), files = every(folder).map((f) => ({ f, name: path.basename(f), last: path.basename(f).match(PIECE)?.at(-1) || '' })).sort((a, b) => b.name.length - a.name.length)
  const named = (steps) => {
    const out = new Set()
    for (const s of steps) {
      let t = s.name === 'read' ? s.args : s.args + '\n' + s.said
      const there = new Set((t.match(PIECE) || []).filter((w) => ENDS.test(w)))
      for (const { f, name, last } of files) if ((there.has(last) || !ENDS.test(last)) && t.includes(name)) { out.add(f); t = t.replaceAll(name, ' ') }
    }
    return out
  }
  // A list of all files or of hits is a look around, and the file that was opened behind it is the one.
  const opened = named(list.filter((s) => !/^(?:glob|grep|repo_map|list_\w+)$/.test(s.name))), found = opened.size ? opened : named(list)
  const first = job(wish, folder), copy = first?.kind === 'copy' && !first.safe && found.size === 2 && [...found].find((f) => f !== first.file), file = copy || (found.size === 1 ? [...found][0] : '')
  const stat = /\.(?:txt|md|csv|tsv)$/i.test(file) ? fs.statSync(path.join(folder, file), { throwIfNoEntry: false }) : null
  const wrote = first?.kind === 'change' || list.some((s) => /^(?:edit|write)$/.test(s.name))
  const small = first?.kind === 'change' || (list.some((s) => s.name === 'edit') && (require('./voice/spoken.cjs').another(wish) || STARTS.test(bare(wish).replace(WORDS.POLITE, ''))))
  return stat?.isFile() && stat.size <= 24000 && !WORDS.TOOLING.test(path.basename(file)) && (first || wrote || !WRITES.test(wish)) ? { file, wish, wrote, small, did: deed(list), copy: !!copy } : null
}
// The text of a file line by line, and what is found in it.
function sheet(file, folder) {
  const rows = fs.readFileSync(path.join(folder, file), 'utf8').split('\n').map((r) => ({ r, w: new Set(words(r).map(stem)) })), lines = rows.filter(({ r }) => r.trim()), table = /\.[ct]sv$/i.test(file), in_ = (w) => rows.some((r) => r.w.has(stem(w)))
  const names = (s) => words(s).filter((w) => w.length > 2 && !/^\d/.test(w) && !KIND.test(w)), here = (s) => { const n = names(s); return n.length > 0 && n.every(in_) }
  // The one line that holds what is to go. "By": the words that "it" stands for. The names of the columns are none. The line goes into the app's own words to the model, so
  // none with a tag in it, such as the one that would end them.
  const holds = (s, by) => {
    const nth = PLACED.exec(s)?.[1].toLowerCase(), it = IT.test(s), n = names(it ? by : s), hit = nth ? [table ? undefined : lines.at(PLACES[nth])] : lines.filter(({ w }) => n.length && n[it ? 'some' : 'every']((x) => w.has(stem(x))))
    return hit.length === 1 && hit[0] && !(table && hit[0] === lines[0]) && hit[0].r.length <= 200 && !/[<>]/.test(hit[0].r) && !REST.test(s) ? hit[0].r.trim() : ''
  }
  // Nothing else stands in that line. In a table "November" is the whole row, and "the 30 in November" is not.
  const full = (s, r) => PLACED.test(s) || (!SOME.test(s) && (table ? !/\d/.test(s) && here(s) && names(s).every((x) => words(r.split(/[,;\t]/)[0]).map(stem).includes(stem(x))) : !DAYS.test(s) && !/[,;+&]|\band\b/i.test(r)))
  // "- [ ] Dentist": what is checked off there gets a cross in its box, and stays.
  const boxed = (say, s) => /^(?:check|tick|cross)/i.test(say) && rows.some(({ r, w }) => /^\W*\[ ?\]/.test(r) && names(s).some((x) => w.has(stem(x))))
  // "Milk" under "Dentist" and "Pay the gym". "A line about the heating" is no entry, and "iPhone" is written like that.
  const tall = lines.every(({ r }) => /^\P{L}*\p{Lu}/u.test(r)), like = (s) => (tall && !LINE.test(s) && /^\p{Ll}+(?!\p{L})/u.test(s) ? s[0].toUpperCase() + s.slice(1) : s)
  return { rows, table, in_, names, here, holds, full, boxed, like }
}
const thing = (say) => OUT.exec(say)?.slice(1).find(Boolean)
/** What the model hears of the parts of a request, "gone" being those that take something out: { lines, whole, adds, tells }. "Lines": the lines where that stands, one for
 * each thing, "whole" when nothing else stands in them, "adds" the new entries, and "tells" all of it for the model, as long as it is clear. Seen with the model of the
 * setup: it looked for a line that says "Take the heater off.", found none, and asked what to remove. And "Take the heater off and add milk." took the place of the line about
 * the heater, five times in a row. */
function told(list, gone, { table, here, holds, full, like }, by) {
  const things = list.filter((_, i) => gone[i]).flatMap((p) => thing(p).split(/\s*,\s*(?:and\s+)?|\s+and\s+/i)).map((s) => ({ s, r: holds(s, by) }))
  // "Milk" for "add milk to it too". These are the words of the person and no quote, because "the ingredients for pancakes" is no entry either.
  const entry = (p) => {
    const m = !table && (ADD.exec(p) || PUT.exec(p) || NOTE.exec(p)), place = [...p.matchAll(WHERE)].at(-1)?.[0] || '', cut = m && place ? m[1].lastIndexOf(place) : -1
    const s = m ? (cut < 0 ? m[1] : m[1].slice(0, cut) + m[1].slice(cut + place.length)).replace(/(?:\s+(?:too|as well|also|again|now|(?:to|on|in) (?:it|there)))+$/i, '').replace(/^that\s+(?=\S+\s+\S)/i, '').trim() : ''
    const near = NEAR.exec(s), by = near && !DAYS.test(near[2]) && near, add = by ? s.slice(0, by.index) : s
    // "Put the heater at the top" moves what is there, and "add 4 PM to the dentist" changes that line.
    if (!add || IT.test(add.split(' ')[0]) || /^(?:all|me|us|you|(?:every|some|any|no)\w*)$/i.test(add) || (/^(?:the|my|our|these|those)\s/i.test(add) && here(add)) || (ONTO.test(add) && here(ONTO.exec(add)[1])) || (by && !here(by[2]) && !PLACED.test(by[2]))) return {}
    return { add, at: by ? `, ${by[1]}` : place.replace(/^.*?\b(top|bottom|start|beginning|end)\b.*$|^.*$/i, (_, x) => (x ? `, at the ${x}` : '')) }
  }
  const rest = list.filter((_, i) => !gone[i]).map((p) => ({ p, ...entry(p) })), adds = rest.filter((x) => x.add), other = rest.filter((x) => !x.add), news = adds.length && { adds: adds.map((x) => x.add) }
  if (things.some((x) => !x.r) || !(things.length || news)) return { ...news }
  const all = [...new Set(things.filter(({ s, r }) => full(s, r)).map((x) => x.r))], some = [...new Set(things.map((x) => x.r))].filter((r) => !all.includes(r)), quote = (list) => list.map((l) => `"${l}"\n`).join('')
  const tells = [
    all.length && `${all[1] ? 'These lines are' : 'This line is'} to be deleted from it:\n${quote(all)}`,
    some.length && `What is to go stands in ${some[1] ? 'these lines' : 'this line'} in it:\n${quote(some)}`,
    ...adds.map(({ add, at }) => `${adds[1] ? 'This' : 'Only this'} is to be added to it${at}: ${like(add)}.\n`),
    other.length && `And this is to be done in it: ${other.map((x) => x.p).join(', and ')}.\n`].filter(Boolean).join('')
  return { ...(things.length && { lines: [...all, ...some], whole: !some.length }), ...news, tells }
}
// "Add it to my list", and there is a list.txt here.
function elsewhere(say, file, folder) {
  const { meant, job } = require('./file-job.cjs'), at = job(say, folder)
  return at ? at.file !== file : [...say.matchAll(/\s(?:in|into|on|onto|to|from|off|out of)\s+(?=(?:the|my|our|this|that)\s)/gi)].some((m) => { const to = meant(say.slice(m.index + m[0].length), folder); return to && to.file !== file })
}
/** The change in a file that a request without the name of one is about: { kind: 'change', file, on }, "on" being the request before it, with what told() gives, "out" where
 * something is to be taken out and nothing else, "later" what else is wanted, and "apart" where that is in another file. "Full": what "and bread too" stands for, "add bread".
 * Null where it is none. */
function onward(said, before, folder) {
  const { meant, job, WORDS: { POLITE, SEEMS, OTHER, NEW, HERE } } = require('./file-job.cjs'), { another, orders } = require('./voice/spoken.cjs')
  // "Can you take the heater off?" is no question, and in "The heater is done, take it off." the reason says what is meant.
  const whole = bare(said).replace(/^((?:can|could|would|will) you\b[^?]*)\?$/i, '$1').replace(/^((?:can|could|would|will) you\b[^?]*)\?(?=\s)/i, '$1.'), two = /^(.{3,90})[,.!;]\s+(\S[^,.!;?]{3,90})[.!]*$/.exec(whole)
  const why = two && !/^(?:in|on|at|from|to)\b/i.test(two[1]) && !orders(two[1]) && STARTS.test(bare(two[2]).replace(POLITE, '')) ? two[1] : '', ask = why ? bare(two[2]) : whole, plain = reasoned(ask.replace(POLITE, ''))
  if (!folder || !plain || whole.length > 160 || ask.length > 120 || /[\n?]/.test(whole) || /[.!;]\s+\S/.test(plain) || /\b(?:if|unless|when|except)\b/i.test(whole) || ASIDE.test(whole)) return null
  // Most requests are about something else, and their first word says so.
  const more = another(ask)
  if (!more && !STARTS.test(plain.replace(HERE, '').replace(/^[\s,]+/, ''))) return null
  const last = about(before, folder), it = last && { kind: 'change', file: last.file, on: last.wish }
  // Both the old file and its copy could be meant.
  if (!it || (last.copy && !HERE.test(whole)) || program(folder) || (NAMED.test(whole) && !whole.toLowerCase().includes(path.basename(last.file).toLowerCase()))) return null
  // One more thing is an entry of a list, or of what was just added to. "Add a dark mode" behind a look at some text is not.
  const notes = NOTES.test(path.parse(last.file).name), listed = last.small || notes
  const paper = sheet(last.file, folder), { rows, table, in_, names, here } = paper
  const far = (s, by = AWAY, any) => [...s.matchAll(by)].some((m) => any || m[1] || !here(s.slice(m.index + m[0].length).split(/\b(?:to|from|by|with|for|at|on|in|into|and|as|before|after)\b/i)[0]))
  if (more) {
    if (!last.wrote || !listed || (/^(?:\W|\b(?:and|also|plus|now|do|the)\b)*same\b/i.test(ask) && far(ask))) return null
    // "Add bread", as if it had been said in full. Seen on a real PC: told only that something is to change, the model wrote "Bread too." into the notes. And "bread to my list" is about that list.
    const full = last.did && !POINTS.test(ask) && `${last.did} ${rid(ask)}`, at = full && (job(full, folder) || onward(full, before, folder))
    return at ? { ...at, full } : elsewhere(ask, last.file, folder) ? null : it
  }
  if (MEANT.test(plain)) return last.small ? it : null
  const say = plain.replace(/[\s.!]+$/, '').replace(last.copy ? HERE : LEAD, '').replace(/^[\s,]+/, '').replace(/\s+for (?:me|us|now)$/i, '').replace(/\s+/g, ' ').trim()
  // "Take the heater off and tell me what is left."
  const cut = ELSE.exec(say), head = cut ? say.slice(0, cut.index) : say
  if (SEEMS.test(head) || OTHER.test(head) || NEW.test(head)) return null
  // "Set it to 35": what was just changed, or the one thing that was asked for, "How much was the gym in December?"
  const it_ = (s) => IT.test(s) && (last.wrote || names(`${last.wish} ${why}`).some(in_)), one = (s) => (here(s) || it_(s)) && !FILES.test(s) && !REST.test(s) && !far(s), number = (s) => /^\d[\d.,:]*(?: ?[ap]\.?m\.?)?$/i.test(s) && words(s).filter((w) => /^\d/.test(w)).every(in_)
  // A number takes the place of a number. In "buy a new filter for the heater" there is none that could become 20.
  const fits = (s, value) => (!STATE.test(value) || in_(value)) && (!NUMBER.test(value) || table || IT.test(s) || number(s) || rows.some(({ r, w }) => NUMBER.test(r) && names(s).some((x) => w.has(stem(x)))))
  // Gives back 'out', 'change', or nothing where it is no change in this file.
  const part = (say) => {
    // "Delete the recordings" stands in the list just like that, so it can be the thing to do, and not the entry to take out.
    const does = words(say).filter((w) => /^\d/.test(w) || (w.length > 2 && !/^(?:the|and|for)$/.test(w))).map(stem), yes = (ok) => (ok ? 'change' : '')
    if (does.length > 1 && rows.some(({ w }) => does.every((x) => w.has(x)))) return ''
    let m
    if ((m = OUT.exec(say))) {
      const s = thing(say), own = /^(?:take|cross|strike|scratch|check|tick)/i.test(say)
      if (PLACED.test(s)) return 'out'
      // "Delete the letter": there is a file of that name. "Shall I delete the file?" "Yes, delete it."
      if (!own && (meant(s, folder) || (IT.test(s) && (table || !(last.small || names(why).some(in_)) || words(/[^.!?\n]*\?\s*$/.exec(text(before.findLast((x) => x.role === 'assistant' && text(x).trim())))?.[0] || '').map(stem).includes(stem(words(say)[0])))))) return ''
      return !one(s) ? '' : paper.boxed(say, s) ? 'change' : 'out'
    }
    if ((m = BACK.exec(say))) return yes(last.small && (IT.test(m[1]) || names(m[1]).every((w) => in_(w) || words(last.wish).map(stem).includes(stem(w)))) && !far(say) && (!m[2] || !STATE.test(m[2]) || in_(m[2])))
    if ((m = ADD.exec(say))) {
      const s = m[1], known = (/^(?:all |both )?(?:the|these|those|my) /i.test(s) || (table && !/\d/.test(s))) && here(s), goes = listed || LINE.test(s) || INTO.test(whole) || (table && /\d/.test(s) && names(s).some(in_))
      return yes(goes && !known && !SUM.test(s) && !TOLD.test(s) && !far(say, AWAY, !/^\d/.test(s)) && !far(say, OF) && (last.wrote || !IT.test(s.split(' ')[0]) || /^that \S+ \S/i.test(s)))
    }
    if ((m = PUT.exec(say))) return yes((last.wrote || !IT.test(m[1])) && !(table && here(m[1])) && !far(say, AWAY, true) && !far(say, OF))
    if ((m = NOTE.exec(say))) return yes(notes && !IT.test(m[1]) && !here(m[1]) && !far(say, AWAY, true))
    if ((m = MAKE.exec(say))) return yes(it_(m[1]) && (NUMBER.test(m[2]) || TIME.test(m[2]) || (last.wrote && names(m[2]).some(in_))))
    if ((m = MADE.exec(say))) return yes(one(m[1]) && fits(m[1], m[2]))
    if ((m = MOVE.exec(say))) { const s = m.slice(1).find(Boolean); return yes(one(s) && !far(say) && fits(s, say.slice(say.indexOf(s) + s.length))) }
    if ((m = SWAP.exec(say))) return yes((one(m[1]) || number(m[1])) && !/^(?:him|her|them|you|free)$/i.test(m[3]) && (/with/i.test(m[2]) || !TIME.test(m[3]) || TIME.test(m[1])) && fits(m[1], m[3]))
    if ((m = BY.exec(say))) return yes(one(m[1]) && NUMBER.test(m[2]) && fits(m[1], m[2]))
    if ((m = CHANGE.exec(say) || WAS.exec(say))) return yes((one(m[1]) || number(m[1])) && fits(m[1], m[2]) && !far(m[2], IN) && (/^(?:change|correct|update|fix)/i.test(say) || !far(say)))
    return ''
  }
  // "Take the heater off and add milk." In "take the heater off and put it on my list" the second part is about another file.
  const all = parts(head), n = all.findIndex((p) => elsewhere(p, last.file, folder)), mine = n < 0 ? all : all.slice(0, n), kinds = mine.map(part)
  if (!mine.length || !kinds.every(Boolean)) return null
  const it_is = told(mine, kinds.map((k) => k === 'out'), paper, `${last.wish} ${why}`), later = [...(n < 0 ? [] : all.slice(n)), ...(cut ? [say.slice(cut.index + cut[0].length)] : [])].join(' and ')
  // "Add milk and put bread on my list": that is most likely the place for both.
  if (n > 0 && it_is.adds) return null
  return { ...it, ...(kinds.every((x) => x === 'out') && { out: true }), ...it_is, ...(later && { later }), ...(n > 0 && { apart: true }) }
}
/** The same for a request that names its file, "take the heater off my notes and add milk": what told() gives, and "later". "Does": { say, by, rest, why }, what stands before
 * that name, the word between them, what stands behind it, and the sentence before. Nothing where it is not clear, and the model only hears that something is to change. */
function plainly({ file, does }, folder) {
  if (!does || !/\.(?:txt|md|csv|tsv)$/i.test(file) || !(fs.statSync(path.join(folder, file), { throwIfNoEntry: false })?.size <= 24000) || /\b(?:if|unless|when|except|but|instead)\b/i.test(`${does.say} ${does.rest}`)) return {}
  const { say, by, rest, why } = does, takes = TAKES.test(say), end = (by ? `x${rest}` : reasoned(say)).replace(CLOSE, '').replace(/[\s.!?]+$/, '').replace(/(?:\s+(?:now|too|as well|also|again|right away|for (?:me|us)))+$/i, ''), cut = ELSE.exec(end), [x, ...more] = parts(cut ? end.slice(0, cut.index) : end), tail = !by ? '' : takes ? x.slice(1).replace(SINCE, '') : x.slice(1)
  const adds = /^(?:add|append|put|write|jot|note|enter|insert|include|log|make)\b/i.test(say), lone = /^(?:\S+(?:\s+down)?|make\s+an?\s+note)$/i.test(say)
  // "Add milk to my notes and my list": the second name is no part that is known here.
  if (tail && (takes || (adds && !/^\s*(?::|,?\s*(?:about|that|saying)\b|(?:right |directly |just )?(?:before|after|behind|under|below|above|beneath|next to)\s)/i.test(tail)))) return {}
  // "Add milk to the top", "put milk on it", "write down that Ben called", "take the heater off".
  const place = `${by} it`, first = !by ? x : adds ? (lone ? `${say} ${tail.replace(/^[\s:,]+/, '')}${/^(?:put|write|jot|enter|insert|include|log)$/i.test(say) ? ` ${place}` : ''}` : `${say}${tail} ${place}`) : takes && /^(?:off|out)\b/i.test(by) ? `${say} ${/^\w+/.exec(by)[0]}` : say + tail
  // "And put it in the car": nothing of that stands in the file, and it is no entry.
  const paper = sheet(file, folder), strange = (p) => { const s = thing(p); return s ? !IT.test(s) && !PLACED.test(s) && !paper.here(s) : ![ADD, PUT, NOTE].some((r) => r.test(p)) && !paper.names(p).some(paper.in_) }
  const n = more.findIndex((p) => strange(p) || elsewhere(p, file, folder)), mine = [first, ...(n < 0 ? more : more.slice(0, n))], it = told(mine, mine.map((p) => !!thing(p) && !paper.boxed(p, thing(p))), paper, why)
  return { ...it, ...(it.tells && (n >= 0 || cut) && { later: [...(n < 0 ? [] : more.slice(n)), ...(cut ? [end.slice(cut.index + cut[0].length)] : [])].join(' and ') }) }
}
module.exports = { onward, plainly, about, bare, rid, parts, STARTS }
