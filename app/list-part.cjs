'use strict'
// web_fetch brings back one page, of a long one only the beginning, and of what is still long the model reads only both ends. "The cheapest of the whole list" was then the
// cheapest on page 1 of 20: the app had compared the rows that were there and called that enough. So the text itself is read for signs that there is more.
const { totals, within, ranked, carried, compares, seeks } = require('./extremes.cjs')
// CUT is what the harness writes where the end of a page is missing, HOLE where it has left out the middle of any long result.
const HEAD = /^Fetched (https?:\/\/\S+) \(HTTP 2\d\d\)/, CUT = '\n(Content truncated. ', GAP = '\n[...]\n', HOLE = /\n\(Omitted \d+ bytes\.[^\n]* Full formatted result stored at: /
const LINK = /\[([^[\]]{1,60})\]\(<?([^\s()<>]{1,2000})>?(?:\s+"[^"\n]{0,300}")?\)/g
const NUMBER = /^(?:(?:go to )?(?:page|seite|p[aá]gina)[\s:]*)?(\d{1,4})$/i
const NEXT = /^(?:(?:next|forward|older|more|(?:load|show|view|see) more|weiter|nächste|suivante?|siguiente)(?![\p{L}\d])[^\n"]{0,24}|[›»→❯>]+)$/iu
// The names under which an address carries the page of a list, or where in the list it begins. "per_page" says how long a page is, and "cpage" turns the comments below an article.
const PAGED = /^(?!cpage$|.*(?:per_?page|size|limit|count|comment|review|repl))(?:pg?|pn|pno|seite|\w*page\w*|pagina\w*|b?_?start\w*(?::int)?|offset|skip|from|after|before|\w*cursor)$/i
const WORD = '(?:page|seite|pagina|pg|p)', LISTED = /(?<!\p{L})(?:results?|items?|products?|entries|records?|rows|hits|matches|listings?|offers?|articles?|posts?|books?|show\p{L}*|view\p{L}*|display\p{L}*|ergebnisse|treffer|artikel|produkte|einträge|résultats|resultados)(?!\p{L})/iu
// "Showing 3 of 24 reviews" is about a part of the page.
const ASIDE = /(?<!\p{L})(?:reviews?|ratings?|comments?|replies|photos?|images?|pictures?|slides?|videos?|bewertungen|kommentare|bilder)(?!\p{L})/iu
// The numbers of a bar stand beside each other, with nothing but signs and the page in view between them. The "2" and "3" in a table of tickets lead to its entries.
const beside = (s) => !/\|[^]*\n/.test(s) && /^[^\p{L}\d]*(?:\d{1,4}[^\p{L}\d]*)?$/u.test(s.replace(/\b(?:page|current|seite|go to|you(?:['’]re| are) on|of)\b/gi, ''))
const plain = (s) => s.replace(/[*_\\]/g, '').replace(/\s+/g, ' ').trim()
// The place of a list without its page: "/laptops/page/3/" and "/laptops/index.html" are "/laptops".
const place = (p) => p.replace(new RegExp(`/${WORD}[/_=-]?\\d+/?$`, 'i'), '').replace(/\/index\.\w+$|\.\w{2,5}$|\/$/i, '')
// Which list an address leads to, whatever page of it. What follows the "#" is a page of its own only when it looks like one: "#/tents".
const route = (u) => (/^#!?\//.test(u.hash) ? u.hash : ''), listOf = (u) => u.host.replace(/^www\./, '') + place(u.pathname) + '?' + [...u.searchParams].filter(([k]) => !PAGED.test(k)).sort().join('&') + route(u)
// Whether an address is the same list a few pages on: 2 if it calls that a page, 1 if it only has a number, otherwise 0. "Next: how to clean a lamp" leads to another article, and "3"
// under a calendar to a day. n: the number that is written on the link. "48" with page=1 in its address changes how many rows a page has.
const DAY = /^(?:19|20)\d\d-?[01]\d-?[0-3]\d/
function onward(u, at, n) {
  if (u.host !== at.host || u.href.split('#')[0] === at.href.split('#')[0]) return 0
  const goes = (v) => !DAY.test(v) && (!n || (/^\d+$/.test(v) && +v >= n - 1))
  if (u.pathname === at.pathname) return [...u.searchParams].some(([k, v]) => at.searchParams.get(k) !== v && PAGED.test(k) && goes(v)) ? 2 : 0
  const from = place(at.pathname), rest = u.pathname.startsWith(from) ? u.pathname.slice(from.length) : '', page = new RegExp(`^[/_-]?${WORD}[/_=-]?(\\d+)(?:\\.\\w{2,5})?/?$`, 'i').exec(rest)
  if (page) return goes(page[1]) ? 2 : 0
  const bare = !/\/(?:19|20)\d\d(?:\/\d\d?)?$/.test(from) && /^[/_-](\d{1,4})(?:\.\w{2,5})?\/?$/.exec(rest)
  return bare && goes(bare[1]) ? 1 : 0
}
// What a line says about itself: "Page 1 of 20", "1 - 24 of 1,117 results", "1000 results - showing 1 to 20", "Showing 24 of 117". In running text, such words are about something else.
function told(line) {
  if (line.length > 400 || !/\d/.test(line) || ASIDE.test(line)) return null
  const t = plain(line.replace(LINK, '$1').replace(/[#|>-]+(?=\s)/g, (m) => (m === '-' ? m : ' '))).replace(/(\d)[,.’'\u00a0\u202f](?=\d{3}(?!\d))/g, '$1'), short = (m, room) => m && t.length < m[0].length + room
  const page = /(?<!\p{L})(?:(next|prev\p{L}*)\s+)?(?:page|seite|p[aá]gina)\s*:?\s*(\d{1,5})\s*(?:of|\/|von|de|sur)\s*(\d{1,6})(?!\d)/iu.exec(t)
  if (short(page, 40)) return +page[3] > 1 ? { now: +page[2] + (!page[1] ? 0 : /^n/i.test(page[1]) ? -1 : 1), of: +page[3] } : null
  const rows = /(?<![\d.])(\d+)\s*(?:-|–|—|to|bis)\s*(\d+)\s+(?:out )?(?:of|von|de|sur)\s+(?:about |over |more than |ca\.? )?(\d+)(?!\d)/iu.exec(t), front = /(?<![\d.])(\d+)\s+(?:results?|items?|products?|entries|records?)(?!\p{L})\D{0,20}(\d+)\s*(?:-|–|—|to)\s*(\d+)(?!\d)/iu.exec(t), seen = /(?<!\p{L})(?:show\p{L}*|view\p{L}*|display\p{L}*|loaded)\s(?:\p{L}+\s)?(\d+)\s+(?:out )?of\s+(\d+)(?!\d)/iu.exec(t)
  const [from, to, all] = short(rows, 60) && (LISTED.test(t) || short(rows, 12)) ? [+rows[1], +rows[2], +rows[3]] : short(front, 90) ? [+front[2], +front[3], +front[1]] : short(seen, 40) ? [1, +seen[1], +seen[2]] : []
  const size = to - from + 1
  return from > 0 && size > 0 && to <= all && size < all ? { now: Math.floor((from - 1) / size) + 1, of: Math.ceil(all / size) } : null
}
// What of its list a result shows, or null where nothing speaks of more. now, of: the page of a fetched one and how many there are at least. cut: some of its text is missing.
// stored: the harness has written all of it into a file and says where.
// next: only the button that leads on is there, so nobody knows how long the list is. ends: the signs with their lines, see open() in list-rows.cjs.
function part(text) {
  const head = HEAD.exec(text), hole = HOLE.exec(text), line = (i) => text.slice(0, i).split('\n').length - 1, ends = hole ? [{ name: 'hole', line: line(text.indexOf(GAP) + 1), all: true }] : []
  if (!head) return hole && { url: '', now: 1, of: 0, cut: true, stored: true, next: '', ends }
  const at = new URL(head[1]), cut = text.lastIndexOf(CUT) + 1, body = cut || hole ? text.slice(0, cut || hole.index) : text, bars = []
  // The number of the page in its own address, where that has one.
  const own = +(/(?:^|[?&/_-])(?:\w*page\w*|pg?|seite)[/_=-]?(\d{1,4})(?!\d)/i.exec(at.pathname + at.search)?.[1] || 0)
  let now = 0, of = 0, next = '', last = -1
  for (const m of body.matchAll(LINK)) {
    const name = plain(m[1]), n = +(NUMBER.exec(name)?.[1] || 0)
    if (!n && !NEXT.test(name)) continue
    let u
    try { u = new URL(m[2], at) } catch { continue }
    const sure = onward(u, at, n)
    if (!sure) continue
    // "Page 2" with no other number beside it leads on like "Next".
    if (!next && (!n || (/\D/.test(name) && n === (own || 1) + 1))) { next = name; ends.push({ name, line: line(m.index) }) }
    if (last < 0 || !beside(body.slice(last, m.index))) bars.push({ from: m.index, pages: new Map(), sure: false })
    const bar = bars.at(-1)
    if (n) bar.pages.set(n, u.href)
    if (!n || (sure > 1 && /^\d+$/.test(name))) bar.sure = true
    last = m.index + m[0].length
  }
  // "2" and "3" lead to other pages of this list. Of the numbers beside each other, the one without a link is the page in view.
  const bar = bars.find(({ pages, sure }) => (pages.has(1) || pages.has(2)) && (sure || new Set(pages.values()).size > 1))
  if (bar) {
    const { pages } = bar, end = Math.max(...pages.keys()), bare = (n) => !pages.has(n) && (pages.has(n - 1) || pages.has(n + 1)), mine = own <= end + 1 ? own : 0
    now = (mine && [mine, mine + 1].find(bare)) || (pages.has(1) && [...pages.keys()].map((n) => n + 1).find((n) => bare(n) && pages.has(n + 1))) || mine || 1
    of = Math.max(now, end)
    ends.push({ name: 'page ' + (now + 1), line: line(bar.from), all: true })
  }
  // A document that says "Page 1 of 3" and further down "Page 2 of 3" is all there.
  const says = body.split('\n').map((l, i) => ({ ...told(l), l, i })).filter((x) => x.of > 1)
  if (says.length && says.every((x) => x.now === says[0].now)) {
    of = Math.max(of, ...says.map((x) => x.of))
    now ||= says[0].now
    for (const { l, i } of says) ends.push({ name: plain(l).slice(0, 60), line: i, all: true })
  }
  if (cut) ends.push({ name: 'cut', line: line(cut), all: true })
  if (!ends.length) return null
  if (now > 1) for (const e of ends) e.late = true
  // A table is torn where a row stands on both sides of what is missing.
  const row = (l) => /^\s*\|/.test(l || ''), [front, back = ''] = body.split(GAP).map((x) => x.split('\n').filter((l) => l.trim()))
  return { url: at.href, now: now || 1, of, cut: !!(cut || hole), stored: !!hole, torn: (!!hole && row(front.at(-1)) && row(back[1])) || (!!cut && row((back || front).at(-1))), next, ends }
}
// What a request wants of a list. all: it says itself that it means the whole one. one: it is about a single page. some: what it looks for can stand on any page, unlike the newest and
// the top five, which stand on page 1, and a summary.
const NOT = '(?! (?:about|right|you|i|that|this|over|day|set|in all|is|was|has|does)\\b)', FREE = '(?<!\\b(?:at|after|above|of|in) )'
const ALL = new RegExp(`\\b(?:whole|entire|complete|full list|every\\w*|${FREE}all${NOT} (?:(?:of )?(?:the|its|these|those) |\\d+ )?(?:[\\w-]+ ){0,2}?\\w+s)\\b`, 'i')
const LIST = /\b(?:whole|entire|complete|full) (?:\w+ )?list\b|\b(?:all|every) (?:the )?pages?\b/i
const FRONT = /\b(?:top|bottom|first|last|latest|newest|(?:most )?recent)\b/i, ONE = /\b(?:this|that|first|front|home|start|current|one|single) ?page\b|\bpage (?:1|one)\b/i, SHORT = /\b(?:summar\w*|overview|tl;?dr|about)\b/i
function wants(said, now) {
  // "All the lamps on this page" are those of one page. Whoever gives the address of page 5 means that one.
  const all = LIST.test(said) || (ALL.test(said) && !ONE.test(said)), one = !all && (ONE.test(said) || now > 1)
  return { all, one, some: !one && !FRONT.test(said) && !SHORT.test(said) && /\p{L}{3}/u.test(said) }
}
// ends: the signs that the rows of the text are not all of them. null: as if they were all.
// earlier: the requests before it about the same text, see goesOn() in web-way.cjs.
function compared(text, ask, ends, earlier) {
  if (!(compares(ask) || earlier?.some(seeks)) || text.length >= 400000) return ''
  const lines = (/^\s*[{[]/.test(text) ? text.replace(/\\n/g, '\n') : text).split('\n'), on = carried(lines, ask, earlier, ends)
  return [...new Set([...[totals, within, ranked].map((f) => f(lines, on?.want || ask, ends)), on?.besides])].filter(Boolean).join('\n')
}
// So many pages of a list the browser reads one after the other. MEASURED: "the cheapest wooden lamp" needs all of the lamps, also where the app cannot tell which of them are of wood.
const FAR = 40, MEASURED = /\b(?:cheap(?:er|est)|expensive|(?:low|high|small|larg|bigg|short|long|old|young|light|heavi|slow|fast|near|clos|few)est)\b/i
const SURE = /\. Use this instead|^(?:Counted|Added up) by the app/m
// What is added to a result: the comparison where that is safe, and otherwise what is missing and how to get it. browser: whether the page can be opened there.
function more(text, ask, browser, earlier) {
  const p = part(text)
  if (!p) return compared(text, ask, undefined, earlier)
  const words = ask.replace(/https?:\/\/\S+/gi, ' '), { url, now, of, cut, stored, torn, next, ends } = p, { all, one, some } = wants(words, now), list = !one && (of > 1 || !!next)
  // The rows as if they were all. Nobody knows how long the news goes on, and "the story with the most comments" is about those in view.
  const rows = compared(text.split('\n').filter((_, i) => !ends.some((e) => e.line === i)).join('\n'), ask, null, earlier)
  const sure = cut || all || (of > 1 && !one) ? compared(text, ask, ends, earlier) : of > 1 ? rows : compared(text, ask, undefined, earlier)
  const short = !sure && (SURE.test(rows) || (!!rows && MEASURED.test(words)) || (torn && compares(words)))
  const is = of > 1 ? `this is only page ${now} of a list with at least ${of} pages` : next ? `this is only the first part of a list. It goes on behind "${next}"` : short ? `only some of this ${url ? 'page' : 'result'} is shown here, the rest was left out` : ''
  if (!is) return sure
  const must = list ? (short && of > 1) || (all && !sure) : short, instead = 'say in the answer that only this part was read.'
  const get = `call web_browser with action "open"${one ? ' and' : ','} url "${url}"${one ? '' : ' and all true'}, which reads ${list ? 'every page' : 'the whole page'}.`
  const how = !must && !(list && some) ? ''
    : stored && !list && !(url && browser) ? ' All of it is stored at the path above.'
    : !browser ? ` So ${instead}`
    : list && of > FAR ? ` These are too many to read. Sort, filter or search the list there with web_browser, or ${instead}`
    : must ? ` The request needs the rest too, so ${get}` : ` If the request is about more than this part, ${get} Otherwise ${instead}`
  return [sure, `Seen by the app: ${is}.${how}`].filter(Boolean).join('\n\n')
}
// Where the rows do not have what the request goes by, see lacks() in extremes.cjs. Many shops load the ratings afterwards or draw them as pictures with a name, and the browser has both.
const LACKS = /^Checked by the app: (these rows [^\n]*)\. So say in the answer that this cannot be told from them\.$/m
function seen(text, ask, browser, earlier) {
  const said = more(text, ask, browser, earlier), what = LACKS.exec(said)?.[1], url = browser && HEAD.exec(text)?.[1]
  if (!what || !url) return said
  if (/ web_browser/.test(said)) return said.replace(LACKS, `Checked by the app: ${what}.`).replace(/ If the request is about more than this part, (.*?) Otherwise .*$/m, ' The request needs the rest too, so $1')
  return said.replace(LACKS, () => `Seen by the app: ${what}. The request needs the rest too, so call web_browser with action "open" and url "${url}", which reads the whole page.`)
}
// Whether a result gives the order to read on, and how: { all }. The app follows it by itself, see onwards() in web-way.cjs.
function rest(text) {
  const m = /^Seen by the app: .* The request needs the rest too, so call web_browser with action "open"(,| and) url "/m.exec(text)
  return m && { all: m[1] === ',' }
}
module.exports = { HEAD, part, seen, rest, wants, compares, compared, listOf, route }
