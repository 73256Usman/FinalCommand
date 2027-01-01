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
const text = (m) => (typeof m?.content === 'string' ? m.content : m?.content?.[0]?.text || ''), rewrite = (...a) => require('./dashes.cjs').rewrite(...a)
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
const MEASURE = new RegExp(String.raw`(?<!\p{L})(${NUMBER}(?:\s*(?:[-–—]|,\s|to|or|and)\s*${NUMBER})*)[\s*_-]*(${UNITS.join('|')})(?!\p{L})(\W+(?:of )?pressure)?`, 'giu')
const unit = (word) => UNITS.findIndex((u) => new RegExp(`^(?:${u})$`, 'i').test(word))
const digits = (n) => (/\p{L}/u.test(n) ? n.toLowerCase().split(/[ -]/).reduce((sum, w) => (w === 'hundred' ? sum * 100 : w === 'thousand' ? sum * 1000 : sum + (ONES.indexOf(w) + 1 || (TENS.indexOf(w) + 2) * 10)), 0) : n.replace(/[, ]/g, ''))
// "14 pounds" of beans on the page are no pressure of 14 pounds.
const measures = (s) => [...s.matchAll(MEASURE)].flatMap(([, list, word, press = /psi/i.test(word)]) => list.match(new RegExp(NUMBER, 'gi')).map((n) => ({ of: unit(word), is: `${digits(n)} ${unit(word)}`, press })))
const POINTS = /\btables? (?:\d|below)/i
function cleaner(page, all, ask, app) {
  const known = new Set(measures(`${page}\n${ask}`).flatMap(({ is, press }) => (press ? [is, `${is} pressure`] : is)))
  const kinds = new Set(all.flatMap((t) => t.rows.flat().join(' ').match(/\p{L}+/gu)).map(unit)), made = (s) => measures(s).some(({ of, is, press }) => kinds.has(of) && !known.has(press ? `${is} pressure` : is))
  const points = page.split(/\n|(?<=[.!?])\s+/).find((s) => POINTS.test(s) && /^\p{Lu}.{30,}\.$/u.test(s)), instead = points ? plain(points) : 'The numbers for this step stand in the table below.'
  // "First": a line begins. "Mark": the number of a step whose first sentence was left out. "Own": a line of a table that the model writes by itself, or the name
  // of one. In 1 of 8 answers all of its minutes were made up. Such a line is left out, and the real tables follow behind the answer.
  // "Row": the line belongs to a table. One with the steps in it stays, because somebody can have asked for it, and then each of its rows stays too.
  let held = '', first = true, mark = '', told = false, own = false, row = false
  const show = (s) => {
    const begin = first ? /^\s*(?:(?:[-*+]|\d{1,3}[.)])\s+|\|[^|]*\|\s*)?/.exec(s)[0] : mark || /^\s*/.exec(s)[0], said = s.slice(first ? begin.length : 0).trimStart(), wrong = made(said)
    if (first) {
      const inside = row
      row = /^\s*\|/.test(s)
      if (!row || !inside) own = row ? !/\bstep/i.test(s) : /^[\s#*]*table \d+[.:]/i.test(s)
    }
    first = false
    if (own) return ''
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
  return { push: (s) => { held += s; return run() }, end: (reason) => run(true) + (done(reason) ? app : '') }
}
// The app puts its tables behind the last word. An answer that goes on with a tool is not over.
const done = (reason) => !!reason && reason !== 'tool_calls'

// "And for quarts at 3,000 feet?" is answered from the tables in the answer before. The real model wrote them down once more in 3 of 4 answers, and in one of these they had a heading
// too many, so that each pressure stood below the wrong height. Such a copy is left out, and the tables of that page follow once more. It is one when its head is like one of the page
// and when each row below stands there too, so nothing is lost. One in a form of its own stays, and so does one about other food or in another unit, even below the same head.
const flat = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), filled = (row) => row.map((c) => c.replace(/\D/g, '') || flat(c)).filter(Boolean)
function copies(pages) {
  const names = pages.flatMap(({ all }) => all.map((t) => flat(t.name))).filter(Boolean)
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

// Takes the tables of such a page out of what the model gets, and leaves their names. Gives back the guard that puts the tables of the last page since the newest
// request below the answer and watches the words above them, and the block that it puts there.
function take(messages) {
  const since = messages.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(text(m))), put = (m, content) => ({ ...m, content: typeof m.content === 'string' ? content : [{ ...m.content[0], text: content }, ...m.content.slice(1)] })
  const before = []
  let shown
  messages.forEach((m, i) => {
    // The model copied these words of the app into its next answer, and the voice read them aloud. Of an earlier answer it gets the tables and where they come from.
    if (m.role === 'assistant' && text(m).includes(HOLDS)) messages[i] = put(m, text(m).replace(HEAD, 'Source:').replace(` ${HOLDS}`, ''))
    // The result is one line. Behind it a note of the app can stand, see nameCheck in truth.cjs.
    const [first, ...rest] = m.role === 'tool' ? text(m).split('\n') : ['']
    if (first[0] !== '{' || !first.includes(BELOW)) return
    let got
    try { got = JSON.parse(first) } catch {}
    const page = got?.opened_page, all = page ? tables(page.text) : []
    if (got && !all.length) return
    // The chat program cuts a long result when a chat gets full. Then nothing may say that the tables stand below.
    let content = text(m).replace(BELOW, ALOUD)
    if (page) {
      const lines = page.text.split('\n'), todo = way(lines, all[0])
      for (const { from, to, own } of all.toReversed()) lines.splice(from, to - from + 1, `(${own && own.replace(/[.:]?$/, '. ')}This table stands below the answer.)`)
      page.text = lines.join('\n')
      content = [JSON.stringify(got), ...rest].join('\n')
      if (i > since) { const app = block(page, all, todo); shown = { block: app, guard: (stream) => rewrite(stream, cleaner(page.text, all, text(messages[since]), app)) } }
      else before.push({ all, app: block(page, all) })
    }
    messages[i] = put(m, content)
  })
  return shown || { block: before.map((p) => p.app).join(''), guard: (stream) => (before.length ? rewrite(stream, copies(before)) : stream) }
}
const block = ({ title, url }, all, todo = []) => ['', `${HEAD} [${plain(title || url)}](${url}). ${HOLDS}`, ...todo.map(plain), ...all.flatMap(({ name, width, rows, notes }) => [...(name ? [`**${plain(name)}**`] : []), rows.map((r) => `| ${r.map(plain).join(' | ')} |`).toSpliced(1, 0, '|' + '---|'.repeat(width)).join('\n'), ...notes.map(plain)])].join('\n\n')
module.exports = { HEAD, HOLDS, BELOW, ALOUD, tables, note, take }
