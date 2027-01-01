'use strict'
// Steps that can hurt somebody come from one page (runtime/python/fc_steps.py), and some of them need a table that stands there: the pressure for a jar of
// green beans depends on the kind of canner and on the height above the sea. The real model never copied such a table, in 12 of 12 answers. It told the
// pressure of one canner as if it held for every canner, and for the other kind it was too low. So the app puts the tables of that page below the answer by
// itself, word for word, and the model gets only their names: told not to name a number of theirs, it named one all the same, and a wrong one.
const BELOW = 'The tables of this page are left out here, because their numbers hold only in their own row and column. The app puts them below your answer by itself, word for word. In the step that needs one, say that the numbers stand in the table below, and name no number of your own there.'
// In an emergency the voice reads every step aloud, because nobody has a hand free to read. There the numbers have to be told.
const ALOUD = 'The table of this page belongs to the steps. Copy it as it stands, because its numbers hold only in their own row and column.'
const HEAD = '**Word for word from this page:**', HOLDS = 'A number holds only in its own row and column. If the text above says something else or leaves a step out, this page is right, so read it before you begin.'
// A cell with more letters than this is a text, on a page that is laid out with the help of a table.
const CELL = 120
const text = (m) => (typeof m?.content === 'string' ? m.content : m?.content?.[0]?.text || ''), mine = (m) => m.role === 'user' && !/^\s*</.test(text(m)), rewrite = (...a) => require('./dashes.cjs').rewrite(...a)
const RULE = /^\|(?:\s*:?-{3,}:?\s*\|)+$/, ROW = /^\|.*\|$/, STAR = /^[*†‡§]/, TITLE = /^table \d/i
const cells = (line) => line.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'))
// What stands on a page is shown as it is. Nothing in it becomes a link, a picture or bold letters.
const plain = (s) => s.replace(/[\\`*_~<>[\]|]/g, '\\$&')

// The line above a table is its name, if it is no sentence.
const named = (s = '') => (TITLE.test(s) || !(STAR.test(s) || /^\||[.!?]\W*$/.test(s)) ? s : '')

// The tables of a page that hold numbers. The name of one fills its first row, or it stands above. The next one can follow without a line between them, and then a
// rule stands below its head. A star in a cell is explained right below the table.
function tables(page) {
  const lines = String(page).split('\n'), found = []
  let open
  lines.forEach((line, i) => {
    if (RULE.test(line)) return
    if (!ROW.test(line)) return open && STAR.test(line) ? (open.notes.push(line), open.to = i) : (open = undefined)
    const row = cells(line), name = row.slice(1).some(Boolean) ? '' : row[0]
    if (!open || open.notes.length || open.width !== row.length || (open.rows.length && (RULE.test(lines[i + 1]) || TITLE.test(name)))) found.push(open = { from: i, own: '', name: named(lines[i - 1]), width: row.length, rows: [], notes: [] })
    if (name && !open.rows.length) open.name = open.own = name
    else open.rows.push(row)
    open.to = i
  })
  return found.filter((t) => t.rows.some((r) => /\d/.test(r.join(' '))) && t.rows.flat().every((c) => c.length <= CELL))
}

// What the page itself says to do, from its only "Procedure:" down to the first table. In 5 of 6 answers about green beans the real model left out the lids or the hot liquid.
function way(lines, { from, own, name }) {
  const at = lines.flatMap((l, i) => (/^procedure:/i.test(l) ? [i] : []))
  return at.length === 1 ? lines.slice(at[0], from - (name && !own ? 1 : 0)) : []
}

// What the model is told about the tables of a page that it gets, or ''.
const note = (page, careful) => (!tables(page).length ? '' : careful === 'alarm' ? ALOUD : BELOW)

// Told that the numbers stand below, the real model still wrote "process at 10 psi for 25 minutes" in 2 of 5 answers, and that canner needs 11. So a sentence with a
// measure of these tables that stands neither in the rest of the page nor in the question is not shown. What the page says about its tables takes its place, once.
const ONES = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
// The long words come first, or "sixteen" is read as six.
const UP = ONES.toReversed().join('|'), NUMBER = String.raw`(?:\d+(?:,\d{3})?(?:\.\d+)?(?:/\d+| ?[½¼¾])?|[½¼¾]|(?:(?:${TENS.join('|')})(?:[ -](?:${UP}))?|${UP})(?: hundred| thousand)?)`
const UNITS = ['psi|lbs?|pounds?', 'min(?:ute)?s?', 'hrs?|hours?', 'ft|feet|foot', 'mg|milligrams?', 'ml|millilit(?:er|re)s?', 'tsps?|teaspoons?', 'tab(?:let)?s?']
const MEASURE = new RegExp(String.raw`(?<!\p{L})(${NUMBER}(?:\s*(?:[-–—]|,\s|to|or|and)\s*${NUMBER})*)[\s*_-]*(${UNITS.join('|')})(?!\p{L})(\W+(?:of )?(?:pressure|psi))?`, 'giu')
const unit = (word) => UNITS.findIndex((u) => new RegExp(`^(?:${u})$`, 'i').test(word))
const digits = (n) => (/\p{L}/u.test(n) ? n.toLowerCase().split(/(?: and)?[ -]/).reduce(([all, part], w) => (w === 'thousand' ? [all + part * 1000, 0] : [all, w === 'hundred' ? part * 100 : part + (ONES.indexOf(w) + 1 || (TENS.indexOf(w) + 2) * 10)]), [0, 0]).reduce((a, b) => a + b) : n.replace(/[, ]/g, ''))
// "14 pounds" of beans on the page are no pressure of 14 pounds.
const measures = (s) => [...s.matchAll(MEASURE)].flatMap(([, list, word, press = /psi/i.test(word)]) => list.match(new RegExp(NUMBER, 'gi')).map((n) => ({ of: unit(word), is: `${digits(n)} ${unit(word)}`, press })))
// On a real PC one table of its own came as "<table><caption>Table 1. ...".
const POINTS = /\btables? (?:\d|below)/i, TAG = /^\s*<\/?(?:table|caption|t(?:head|body|foot|r|h|d))\b/i
// "Given" is what the model got for a question that goes on with these tables. A number in its columns is right, mostly without a unit there, and a height is no advice. At 9,000 feet the model told
// 14 pounds for a canner whose table ends at 8,000. The rest of the page does not count then: it says how many pounds of beans fit in, and these were 14 as well.
function cleaner(page, all, ask, app, given = '') {
  const known = new Set(measures([page, ask, given].join('\n')).flatMap(({ is, press }) => (press ? [is, `${is} pressure`] : is))), free = new Set((given.match(/^\|.*/gm) || []).join().match(/\d+(?:,\d{3}|\.\d+)?/g))
  const kinds = new Set(all.flatMap((t) => t.rows.join().match(/\p{L}+/gu)).map(unit)), made = (s) => measures(s).some(({ of, is, press }) => kinds.has(of) && !(given && (of === FEET || free.has(is.split(' ')[0]))) && !known.has(press ? `${is} pressure` : is))
  const points = page.split(/\n|(?<=[.!?])\s+/).find((s) => POINTS.test(s) && /^\p{Lu}.{30,}\.$/u.test(s)), names = given ? all.map((t) => flat(t.name)) : [], [lead] = (given.split(END)[1] || '').split(/\n|<\/sys/)
  const instead = given.includes(ASK) ? 'One number here depends on the height above the sea. How many feet above the sea do you live?' : points ? plain(points) : 'The numbers for this step stand in the table below.'
  // "First": a line begins. "Mark": the number of a step whose first sentence was left out. "Own": a line of a table that the model writes by itself, or the name
  // of one. In 1 of 8 answers all of its minutes were made up. Such a line is left out, and the real tables follow behind the answer.
  // "Row": the line belongs to a table. One with the steps in it stays, because somebody can have asked for it, and then each of its rows stays too.
  let held = '', front = lead && lead + ' ', first = true, mark = '', told = !!lead, led = 0, own = false, row = false
  const show = (s) => {
    const begin = first ? /^\s*(?:(?:[-*+]|\d{1,3}[.)])\s+|\|[^|]*\|\s*)?/.exec(s)[0] : mark || /^\s*/.exec(s)[0], said = s.slice(first ? begin.length : 0).trimStart(), wrong = made(said)
    if (first) {
      const inside = row
      row = /^\s*\|/.test(s)
      if (!row || !inside) own = row ? !/\bstep/i.test(s) : /^[\s#*]*table \d+[.:]/i.test(s) || names.includes(flat(s)) || (!!given && TAG.test(s))
    }
    first = false
    // The model wrote the sentence of the app once more behind its answer.
    if (own || (lead && flat(s) === flat(lead) && led++)) return ''
    if (wrong && told && !row) { mark = begin; return '' }
    mark = ''
    // "Process as Table 1 below says" has pointed there already.
    told ||= wrong || POINTS.test(said)
    return begin + (wrong ? instead : said)
  }
  const run = (end) => {
    let out = ''
    while (held) {
      const at = /\n|(?<!^\s*\d{1,3})[.!?][\]*_)"'”]*(?=\s)/.exec(held)
      if (!at && !end) return out
      const to = !at ? held.length : at[0] === '\n' ? at.index : at.index + at[0].length
      if (to) out += show(held.slice(0, to))
      else { out += own ? '' : '\n'; row &&= !first; first = true }
      held = held.slice(to || 1)
    }
    return out
  }
  return { push: (s) => { held += front + s; front = ''; return run() }, end: (reason) => run(true) + (done(reason) ? app : '') }
}
// The app puts its tables behind the last word. An answer that goes on with a tool is not over.
const done = (reason) => !!reason && reason !== 'tool_calls'

// "And for quarts at 3,000 feet?" is answered from the tables in the answer before. The real model wrote them down once more in 3 of 4 answers, and in one of these they had a heading
// too many, so that each pressure stood below the wrong height. Such a copy is left out, and the tables of that page follow once more. It is one when its head is like one of the page
// and when each row below stands there too, so nothing is lost. One in a form of its own stays, and so does one about other food or in another unit, even below the same head.
const flat = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), filled = (row) => row.map((c) => c.replace(/\D/g, '') || flat(c)).filter(Boolean)
function copies(pages) {
  const names = pages.flatMap(({ all, app }) => [source(app).split('\n\n')[1], ...all.map((t) => t.name)].map(flat)).filter(Boolean)
  // An empty cell on a page means the one above it: "Hot and Raw" holds for the pints and for the quarts.
  const held = pages.map(({ all, app }) => ({ app, rows: all.flatMap((t) => { let up = []; return t.rows.map((r) => filled((up = r.map((c, n) => c || up[n] || '')))) }) }))
  const like = (row) => held.some(({ rows }) => rows.some((r) => r.filter((c) => row.includes(c)).length > 0.6 * Math.max(r.length, row.length)))
  const shown = new Set()
  // "Open": the line can be none of a table, so it is shown while it is being written. "Wait": the name and the lines of a table that can be a copy, until it is over. "Own": the line before it
  // belongs to one that stays.
  let line = '', open = false, wait = '', table = [], own = false
  const judge = () => {
    const [head, ...below] = table, page = head && held.findLast(({ rows }) => (below.length ? below : table).every((row) => rows.some((r) => row.every((c) => r.includes(c))))), out = page ? '' : wait
    if (page) shown.add(page.app)
    wait = ''
    table = []
    return out
  }
  const next = (part, end) => {
    const over = end || part.endsWith('\n')
    if (open) { open = !over; return part }
    line += part
    const is = /^\s*\|/.test(line), said = is ? '' : flat(line)
    if (!over && (is || (line.length < 400 && (!said || names.some((n) => n.startsWith(said)))))) return ''
    const row = is ? filled(cells(line)) : []
    let out = !is && table.length ? judge() : ''
    if (is ? table.length || (!own && like(row)) : over && (names.includes(said) || (wait && !said))) {
      wait += line
      if (row.length) table.push(row)
    } else {
      out += wait + line
      wait = ''
    }
    own = is
    line = ''
    open = !over
    return end ? out + judge() : out
  }
  return { push: (s) => s.split(/(?<=\n)/).map((part) => next(part)).join(''), end: (reason) => next('', true) + (done(reason) ? [...shown].join('') : '') }
}

// "And for quarts at 3,000 feet?", "What pressure do I need for quarts?": every word of it stands in the tables below the answer before, or says nothing by itself. "And for beef?" is about
// something else, and "How do I use the gauge?" wants no number. Told to read the tables, the real model gave 12 pounds for both kinds of canner, and one of them needs 15 there. So the app
// picks the column for the height, and the model gets no other.
const THERE = 'The person goes on with the tables below your last answer. These are their columns for this question. Answer in one short paragraph without a list: the numbers of each table below together with what that table is for, because they differ. Write no table of your own: the app puts them below your answer once more.'
const SMALL = /^(?:and|but|for|the|with|whats?|which|how|long|many|much|about|same|when|its|our|above|below|over|under|from|then|than|more|less|higher|lower|between|around|almost|instead|please|you|are|does|need|take|use|should|must|have|has|can|will|live|set|enough|right|okay|correct|safe|sea|level|height|altitude|elevation)$/
const HOW = /\bhow (?:do|does|can|should|to)\b|\bhow much (?!(?:pressure|time)\b)|\b(?:pounds?|lbs?) of (?!pressure\b)|\bwhat(?:['’]?s| is) an?\b/i
const words = (s) => (s.toLowerCase().match(/\p{L}+/gu) || []).filter((w) => (w.length > 2 || unit(w) >= 0) && !SMALL.test(w)).map((w) => w.replace(/s$/, ''))
// Without a height the model named all six pressures, in ninety words. Whoever listens wants the one that is theirs. So a sign stands in their place. Told so below the table, the model read
// that out as if it were a line of the page. And told only here that some number depends on the height, it made up longer times for higher places, in 4 of 4 answers to "How long do quarts
// take?". So the head of each column says it, see cut.
const ASK = 'Where "?" stands, the person has not told the height above the sea yet. Say which number is missing, and ask how many feet above the sea the person lives.'
// At 9,000 feet it made up 14 pounds and 10 pounds for a table that ends at 8,000, and "standard pressure should be used". So it does not get such a table, and the app itself says that.
const END = 'The app itself says this in front of your answer: ', ends = ({ name }) => (name ? `the table "${plain(name.replace(/^table \d+\W+(?=\w)|\W+$/gi, ''))}"` : 'one of the tables')
// "2,001 - 4,000 ft", "Above 1,000 ft", "I live at 3,000 feet", "at sea level": from which height to which one. "3,000 feet above sea level" begins nowhere else than "3,000 feet".
const FEET = unit('feet'), SEA = /(?<!(?:\b(?:above|over|not)|n['’]t)\b[^.?!\d]{0,15})\bsea level\b/i, SIDE = new RegExp(String.raw`\b(?:(above|over|(?:more|higher) than)|(below|under|(?:less|lower) than)|up to) ${NUMBER} ?(?:${UNITS[FEET]})\b`, 'i')
function span(s) {
  const at = measures(s.replace(SEA, '0 feet')).filter((m) => m.of === FEET).map((m) => parseFloat(m.is)), [side, over, under] = SIDE.exec(s) || []
  return at.length ? [side && !over ? 0 : Math.min(...at) + (over ? 1 : 0), over ? Infinity : Math.max(...at) - (under ? 1 : 0)] : undefined
}
// The app asks for the height, and "about three thousand" is an answer to that.
const LONE = new RegExp(String.raw`^(?:\W*(?:and|but|or|how|what|if|i|we|it|that|is|am|are|m|s|re|at|live|my|our|the|height|altitude|elevation|about|around|almost|nearly|roughly|maybe|probably|like|just|think|guess|would|be|um|uh)\b)*\W*(${NUMBER})( ?(?:${UNITS[FEET]})\b)?(?:\W+(?:above (?:the )?sea(?: level)?|i think|i guess|maybe|or so))*\W*$`, 'i')
// The pages count in feet, and not everybody does. Somebody writes "3.000", and who speaks says "five thousand two hundred and eighty".
const METERS = new RegExp(String.raw`(${NUMBER}) ?(?:m|met(?:er|re)s?)\b`, 'gi'), COUNT = `(?:${TENS.join('|')}|${UP})`, SPOKEN = new RegExp(String.raw`\b${COUNT}(?:[ -](?:and )?(?:${COUNT}|hundred|thousand))*\b`, 'gi')
function feet(said) {
  const s = said.replace(/(?<=\d)[.\s'’](?=\d{3}\b)/g, ',').replace(SPOKEN, digits).replace(METERS, (_, n) => `${Math.round(digits(n) * 3.28084)} feet`), [, n, unit] = LONE.exec(s) || []
  return n && digits(n) > 99 ? `${n} feet` : unit ? '0 feet' : s
}
// "I live at 3,000 feet. How do I can green beans?" tells the height, and "I live 500 feet from the lake" does not. The app asks once too often before it takes a wrong one.
const AT = new RegExp(String.raw`\b(?:at|altitude|elevation|height)\b(?:\W+(?:an?|here|of|is|about|around|almost|nearly|roughly|just|over))*\W+${NUMBER} ?(?:${UNITS[FEET]})\b(?!\W+(?:from|away|off|down|distance)\b)|${NUMBER} ?(?:${UNITS[FEET]}) (?:above (?:the )?sea|up)\b(?! (?:the|an?|from)\b)`, 'i')
// Not everybody knows it, and that leaves the question as it was.
const DUNNO = /^\W*(?:(?:sorry|sir|no|um|uh|well|oh|i|we|m|am|re|are|ve|have|got|really|honestly)\b\W*)*(?:do(?:n['’]?t| not) (?:really )?know|no (?:idea|clue)|not (?:really |quite )?sure|dunno)\b(?:\W+(?:that|it|the|my|our|how|high|height|altitude|elevation|i|we|live|is|am|are|above|sea|level|sir|sorry|exactly))*\W*$/i
function cut(t, height) {
  const spans = t.rows.map((r) => r.map(span)), heads = spans.flatMap((r, n) => (r.filter(Boolean).length > 1 ? [n] : [])), [at] = heads, of = spans[at]
  // Nothing is left out of a table with its heights in the rows, with two rows of them, or with one that the app cannot read.
  if (heads.length !== 1 || of.some((s) => s && s[0] === s[1])) return t
  const fits = of.map((s) => !s || (height && s[0] <= height[1] && height[0] <= s[1])), first = of.findIndex(Boolean), blank = !fits.some((f, i) => f && of[i])
  if (blank) fits[first] = true
  // A star below the table can say that more time is needed up there.
  const fixed = !/\b(?:altitude|elevation|height|feet|ft)/i.test(t.notes), says = blank && of.map((s, i) => (s ? 'depends on the height' : fixed && t.rows.slice(at + 1).some((r) => /\d/.test(r[i])) ? 'the same at every height' : ''))
  let up = []
  const rows = t.rows.map((r, n) => {
    // The name of these columns stands above the first of them.
    if (n <= at) return r.map((c, i) => (n === at && says[i] ? [!of[i] && c, says[i]].filter(Boolean).join(', ') : c || (of[i] && r.slice(first, i).findLast(Boolean)) || ''))
    // Below, an empty cell means the one above it, and where there is a number for one height only, that cell has none. A row with nothing but its first cell is the name of the next ones.
    const none = r.every((c, i) => !c || !of[i])
    return (up = r.slice(1).some(Boolean) ? r.map((c, i) => c || ((none || !of[i]) && up[i]) || '') : r)
  })
  return { ...t, blank, rows: rows.map((r, n) => r.map((c, i) => (blank && n > at && i === first && r.some((x, k) => x && of[k]) ? '?' : c)).filter((_, i) => fits[i])) }
}
const typed = (m) => require('./places.cjs').typed(text(m)), { bare } = require('./still-about.cjs')
// "Okay, thanks" says nothing. A message without a word does, because it brings a photo or a file.
const idle = (m) => { const s = typed(m).trim(); return !!s && s.length <= 200 && !bare(s) }
// What the model is told for such a question, or '' where it is another one.
function pick(before, said) {
  if (DUNNO.test(said)) { const note = last(before); return note.includes(ASK) ? note : '' }
  const at = before.findLastIndex((m) => found(m)?.all?.length)
  if (at < 0) return ''
  const { all } = found(before[at]), there = words(all.flatMap((t) => [t.name, ...t.rows]).join(' ')), kinds = there.map(unit), has = (of) => of >= 0 && kinds.includes(of)
  const fits = (s) => { const left = words(s); return s.length <= 200 && !HOW.test(s) && !!(left.length || span(s)) && left.every((w) => there.includes(w) || has(unit(w))) }
  // Behind "And for beef?" or a photo of it the quarts are those of the beef. Somebody who interrupts the answer never sees its tables, and goes on with them all the same.
  const between = before.slice(at).filter((m) => mine(m) && !idle(m) && !DUNNO.test(typed(m))), [own, ...since] = [typed(before.slice(0, at).findLast(mine)), ...between.map(typed), said].map((s) => feet(bare(s.slice(0, 1000))))
  if (between.some((m) => [].concat(m.content).some((p) => p.type === 'image_url')) || !since.every(fits)) return ''
  // "And for pints?" behind "I live at 3,000 feet" means the same height. "My table is six feet long" is none, and "about six feet" and sea level are one.
  const height = [(AT.exec(own) || SEA.exec(own) || [''])[0], ...since].map(span).findLast((h) => h && (h[1] > 99 || !h[0]))
  const cuts = all.map((t) => cut(t, height)), blank = cuts.filter((t) => t.blank)
  return [THERE + (!blank.length ? '' : height ? ` ${END}There is no number for this height in ${blank.map(ends).join(' and ')}.` : ' ' + ASK), ...laid(cuts.filter((t) => !height || !t.blank))].join('\n\n')
}
// What the newest answer of a chat rests on, and whether the app has asked there how high the person lives. "In Denver" is an answer to that, and stands in no table.
const last = (before) => { const at = before.findLastIndex(mine); return pick(before.slice(0, at), typed(before[at])) }, asksHeight = (before) => last(before).includes(ASK)

// The page with tables that a careful search has opened, out of its result. The result is one line. Behind it a note of the app can stand, see nameCheck in truth.cjs.
function found(m) {
  if (m.role !== 'tool' || !text(m).includes(BELOW)) return
  const [first, ...rest] = text(m).split('\n')
  if (first[0] !== '{' || !first.includes(BELOW)) return
  let got
  try { got = JSON.parse(first) } catch {}
  return { got, rest, page: got?.opened_page, all: got?.opened_page ? tables(got.opened_page.text) : [] }
}

// Takes the tables of such a page out of what the model gets, and leaves their names. Gives back the guard that puts the tables of the last page since the newest
// request below the answer and watches the words above them, and the block that it puts there.
function take(messages) {
  const since = messages.findLastIndex(mine), put = (m, content) => ({ ...m, content: typeof m.content === 'string' ? content : [{ ...m.content[0], text: content }, ...m.content.slice(1)] })
  // With the columns for "And for quarts at 3,000 feet?" the model gets no other one, and neither in what it has answered before.
  // Of the person's own words the beginning is enough, because a long list of numbers in the chat would hold up the app.
  const given = messages.slice(since).map(text).find((s) => s.includes(THERE)), asked = (...of) => of.map((m) => text(m).slice(0, 1000)).join('\n'), before = []
  let shown
  messages.forEach((m, i) => {
    if (m.role === 'assistant' && text(m).includes(HOLDS)) messages[i] = put(m, given ? text(m).split(HEAD)[0].trimEnd() : source(text(m)))
    const { got, rest, page, all } = found(m) || {}
    if (!all || (got && !all.length)) return
    // The chat program cuts a long result when a chat gets full. Then nothing may say that the tables stand below.
    let content = text(m).replace(BELOW, ALOUD)
    if (page) {
      const lines = page.text.split('\n'), todo = way(lines, all[0])
      for (const { from, to, own } of all.toReversed()) lines.splice(from, to - from + 1, `(${own && own.replace(/[.:]?$/, '. ')}This table stands below the answer.)`)
      page.text = lines.join('\n')
      content = [JSON.stringify(got), ...rest].join('\n')
      if (i > since) { const app = block(page, all, todo); shown = { block: app, guard: (stream) => rewrite(stream, cleaner(page.text, all, asked(messages[since]), app)) } }
      else before.push({ all, app: block(page, all) })
    }
    messages[i] = put(m, content)
  })
  const { all, app } = before.at(-1) || {}
  return shown || { block: before.map((p) => p.app).join(''), guard: (stream) => (!app ? stream : rewrite(stream, given ? cleaner('', all, asked(...messages.filter(mine)), app, given) : copies(before))) }
}
// The model copied these words of the app into its next answer, and the voice read them aloud. Of an earlier answer it gets the tables and where they come from.
const source = (s) => s.replace(HEAD, 'Source:').replace(` ${HOLDS}`, '')
const laid = (all) => all.flatMap(({ name, rows, notes }) => [...(name ? [`**${plain(name)}**`] : []), rows.map((r) => `| ${r.map(plain).join(' | ')} |`).toSpliced(1, 0, '|' + '---|'.repeat(rows[0].length)).join('\n'), ...notes.map(plain)])
const block = ({ title, url }, all, todo = []) => ['', `${HEAD} [${plain(title || url)}](${url}). ${HOLDS}`, ...todo.map(plain), ...laid(all)].join('\n\n')
module.exports = { HEAD, HOLDS, BELOW, ALOUD, THERE, tables, note, idle, pick, last, asksHeight, take }
