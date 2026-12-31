'use strict'
// Puts the pages of one list together. A page is { url, title, lines, lists, no }: its text, which lines belong to which entry of which list (see fcPage.read), and which lines only turn the pages.
const bare = (l) => l.replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim()
const span = (l) => [l.at[0][0], l.at.at(-1)[1]]
const count = (all) => { const n = new Map(); for (const x of all) n.set(x, (n.get(x) || 0) + 1); return n }
// "12 seconds ago", "ends in 02:13:05": what goes on by itself between two looks at a page.
const tick = (s) => s.replace(/\d{1,3}:\d{2}:\d{2}|\d+\s?(?:s|secs?|seconds?|sek|sekunden?)(?!\p{L})|\d+(?=\s?(?:m|mins?|minutes?|minuten?)[\s,]\s?\d+\s?(?:s|secs?|seconds?|sek|sekunden?)(?!\p{L}))/giu, '#')
// The same list on another page: it stands in the same boxes, and its entries are of the same kind.
function match(l, from, to) {
  const like = (page) => page.lists.filter((x) => x.way === l.way && (!x.kind.length || !l.kind.length || x.kind.some((c) => l.kind.includes(c)))), here = like(from), there = like(to)
  return there[there.length === 1 || here.length === 1 ? 0 : here.indexOf(l)]
}
// How much of the words of two entries is the same, from 0 to 1.
function near(a = '', b = '') {
  if (a === b) return 1
  const x = a.split(/\s+/), y = b.split(/\s+/), left = count(y)
  return x.filter((w) => left.get(w) > 0 && left.set(w, left.get(w) - 1)).length / Math.max(x.length, y.length)
}
// Two lists beside each other. a, b: their entries. kept: how many of a are in b as well. An entry is known by its link, where no other one has the same, and else by its words.
function pair(before, list, now, to) {
  const [a, b] = [[before, list], [now, to]].map(([page, l]) => l.at.map(([i, j, link]) => ({ link, text: tick(page.lines.slice(i, j + 1).map(bare).join('\n')) })))
  const [m, n] = [a, b].map((l) => count(l.map((x) => x.link))), own = (x) => !!x.link && (m.get(x.link) || 0) < 2 && (n.get(x.link) || 0) < 2, left = count(b.map((x) => x.text))
  return { a, b, own, kept: a.filter((x) => (own(x) ? n.has(x.link) : left.get(x.text) > 0 && left.set(x.text, left.get(x.text) - 1))).length }
}
// Whether the entries b are the entries a and some more: "Load more" keeps what was there.
function grown({ a, b, own, kept }, turned) {
  if (b.length <= a.length) return false
  const most = (n) => n >= a.length * 0.8
  if (most(kept)) return !turned || new Set(a.map((x) => (own(x) ? x.link : x.text))).size > 1
  // Something in every row may have changed a little, such as how many people look at it.
  const from = (k) => most(a.filter((x, i) => { const y = b[k + i]; return x.text === y.text || (!(own(x) && own(y)) && near(x.text, y.text) >= 0.6) }).length)
  return !turned && (from(0) || from(b.length - a.length))
}
// What a step has done to the lists: { how, list, to }. list stood on the page before, and to is the same list now.
// line: where the button stood. turned: it said "Next" or a number, and not "more". quiet: the page says that this is still the same part of the list.
function step(before, now, { line = -1, turned = false, quiet = false } = {}) {
  const found = []
  for (const list of before.lists) {
    const [from, end] = span(list), to = match(list, before, now)
    if (list.at.some(([a, b]) => a <= line && line <= b)) continue
    const far = line < 0 ? 0 : line > end ? line - end : (from - line) * 2 + 4, put = (how) => found.push({ how, list, to, far, size: to ? to.at.reduce((n, [a, b]) => n + b - a + 1, 0) : 0 })
    if (!to) { put('gone'); continue }
    const x = pair(before, list, now, to), [few, many] = [x.a.length, x.b.length].sort((p, q) => p - q)
    if (grown(x, turned)) put('grown')
    else if (x.kept >= many * 0.8) continue
    // Prices that go up and down all the time are no other entries.
    else if (quiet && few === many && x.a.every((e, i) => near(e.text, x.b[i].text) >= 0.6 && !(x.own(e) && x.own(x.b[i]) && e.link !== x.b[i].link))) put('same')
    // On a new page nearly every entry is another one. Where most stay, only something in them has changed.
    else if (x.a.length < 2 || x.kept <= few * 0.4) put('next')
  }
  // The button of a list stands right below it, or else right above. Of lists within each other it is the outer one.
  const real = found.filter((x) => x.how !== 'gone'), more = turned ? [] : real.filter((x) => x.how === 'grown'), all = more.length ? more : real.length ? real : found, best = Math.min(...all.map((x) => x.far))
  return all.filter((x) => x.far <= best + 2).sort((a, b) => b.size - a.size)[0] || null
}
// The lines of a further page that belong to its part of the list, with a heading that only this page has: "Matchday 13" over its table.
function part(page, list, before) {
  const [from, to] = span(list), old = new Set(before.lines.map(bare)), title = String(page.title || '').trim()
  const own = (l) => /^#/.test(l) && !old.has(bare(l)) && bare(l).replace(/^#+ /, '') !== title && !/\b(?:page|seite|p[aá]gina)\s*\d/i.test(l)
  for (let i = Math.max(0, from - 4); i < from; i++) if (own(page.lines[i])) return [i, to]
  return [from, to]
}
// Where the lists tell nothing: what the lines have in common with those of the page before stands around the list, and the rest is new. kept: all that was there is still there. at: the line behind which it goes.
// moved: the page itself says that this is another part of the list. Then a single row with another number is that part.
function news(before, now, line = -1, moved = false) {
  const last = before.lines, lines = now.lines, old = [...before.no], fresh = now.no, same = (x, y) => bare(x) === bare(y)
  let a = 0, b = 0, c = 0, d = 0, tail = -1, top = 0, foot = 0
  // "More" is gone when nothing more follows.
  if (line >= 0) old[line] = true
  for (;;) if (a < last.length && c < lines.length && same(last[a], lines[c])) { a++; c++; top++; if (!old[a - 1]) tail = a - 1 } else if (a < last.length && old[a]) { a++; top = 0 } else if (c < lines.length && fresh[c]) { c++; top = 0 } else break
  for (;;) if (b < last.length - a && d < lines.length - c && same(last.at(-1 - b), lines.at(-1 - d))) { b++; d++; foot++ } else if (b < last.length - a && old.at(-1 - b)) { b++; foot = 0 } else if (d < lines.length - c && fresh.at(-1 - d)) { d++; foot = 0 } else break
  // What every entry begins or ends with, such as "In stock", is the same on every page as well, but belongs to the entries.
  const bone = (l) => bare(l).replace(/\d[\d.,]*/g, '#'), both = [...last.slice(a, last.length - b), ...lines.slice(c, lines.length - d)].map(bone), often = (l) => both.filter((x) => x === bone(l)).length > 2
  if (a < last.length - b) {
    for (let k = Math.min(top, 6); k; k--) if (often(lines[c - k])) { a -= k; c -= k; break }
    for (let k = Math.min(foot, 6); k; k--) if (often(lines[lines.length - d + k - 1])) { b -= k; d -= k; break }
  }
  // Some sites read out the title of every new page, and others draw the names of the columns once more when somebody scrolls.
  const had = new Set(last.map(bare)), all = lines.flatMap((l, i) => (i >= c && i < lines.length - d && !fresh[i] && l !== now.title ? [i] : [])), gone = last.slice(a, last.length - b).filter((_l, i) => !old[a + i])
  if (all.every((i) => had.has(bare(lines[i]))) || (!moved && all.length === gone.length && all.length < 4 && all.every((i, k) => bone(lines[i]) === bone(gone[k])))) return null
  return { from: all[0], to: all.at(-1), at: a < last.length - b ? last.length - b - 1 : tail, kept: a >= last.length - b, fresh: all.map((i) => bare(lines[i])) }
}
// The lists of a page that lie in this part of it, the longest first.
const inside = (page, [from, to]) => page.lists.filter((l) => l.at.some(([a, b]) => a >= from && b <= to)).sort((x, y) => { const [a, b] = [x, y].map(span); return b[1] - b[0] - a[1] + a[0] })
// Where entries stand now, whose lines have moved to other places, or to none (-1).
const moved = (at, place) => at.map(([a, b, link]) => { const all = place.slice(a, b + 1).filter((x) => x >= 0); return all.length ? [Math.min(...all), Math.max(...all), link] : null }).filter(Boolean)
// One text out of all pages. The entries of the later ones go behind the last entry of their list on the first page. A later page has: of, its part of the lines. list, the list that goes on there, and root, the same one on the first page. at, the line of the first page behind which it goes.
// Every page counts its numbers from 1, so in this text they tell their page as well: 2014 is number 14 on the second one. far: whether there is more than one page, or the browser shows none of them any more.
// out: which lines of a page are no part of its text, such as the buttons that turn it.
function together(book, far, out) {
  let high = 0
  for (const p of book) for (const l of p.lines) for (const m of l.matchAll(/\[(\d+)\]/g)) high = Math.max(high, +m[1])
  const base = 10 ** Math.max(3, String(high).length), told = (k, l) => (far ? l.replace(/\[(\d+)\]/g, (_a, n) => `[${(k + 1) * base + +n}]`) : l)
  const [first, ...later] = book, lines = [], places = [], gone = out(first)
  let loose = -1
  // With the same words and the same link it is the same thing: an advert on every page, or an entry that has moved on to the next page meanwhile.
  const seen = new Set(), key = (p, [a, b, link]) => link + p.lines.slice(a, b + 1).map(bare).join('\n')
  for (const l of new Set(later.map((p) => p.root).filter(Boolean))) for (const x of l.at) seen.add(key(first, x))
  // On some sites every page begins with the last entry of the one before. A single time that can be chance.
  const words = (p, [a, b]) => p.lines.slice(a, b + 1).map(bare).join('\n'), once = (p, l, x) => l.at.filter((y) => words(p, y) === words(p, x)).length < 2
  const laps = later.length > 1 && later.every((p, k) => { const old = k ? later[k - 1].list : p.root, x = old?.at.at(-1), y = p.list?.at[0]; return x && y && words(k ? later[k - 1] : first, x) === words(p, y) && once(p, p.list, y) && once(k ? later[k - 1] : first, old, x) })
  const add = (l) => lines.push(l) - 1
  const further = (i) => later.forEach((p, k) => {
    if (p.at !== i) return
    const no = out(p), [a, b] = p.of, twice = (p.list?.at || []).filter((x, i) => { const s = key(p, x), old = (x[2] && seen.has(s)) || (laps && !i); seen.add(s); return old }), last = lines.findLast((l) => !/^\[\d+\] /.test(l)) || ''
    const place = (places[k] = p.lines.map((l, j) => (j < a || j > b || no[j] || twice.some(([x, y]) => x <= j && j <= y) ? -1 : add(told(k + 1, l)))))
    // From here on the rows are not written like those before them, so no comparison finds them.
    if (loose < 0 && / \| /.test(last) && !p.lines.some((l, j) => place[j] >= 0 && / \| /.test(l))) loose = place.find((x) => x >= 0) ?? -1
  })
  further(-1)
  const place = first.lines.map((l, i) => { const at = gone[i] ? -1 : add(told(0, l)); further(i); return at })
  // The lists go on where their entries on the other pages stand now.
  const lists = first.lists.map((l) => ({ ...l, at: moved(l.at, place) }))
  let whole = true
  later.forEach((p, k) => {
    if (!places[k]) return
    const all = inside(p, p.of), to = all.map((l) => lists[first.lists.indexOf(match(l, p, first))])
    all.forEach((l, i) => { const at = moved(l.at, places[k]); if (to[i]) { to[i].at.push(...at); to[i].cards ||= l.cards } else lists.push({ ...l, at }) })
    // Where a page has not told its entries, the others alone are not the list.
    if (!all.some((l, i) => l.cards || to[i]?.cards)) whole = false
  })
  for (const l of lists) { l.at.sort((x, y) => x[0] - y[0]); l.cards &&= whole }
  return { lines, lists: lists.filter((l) => l.at.length), loose, base }
}
// The page of the book that the browser shows: the one of whose part most lines are there, or -1.
function viewed(book, now) {
  const read = (l) => l.map((x) => tick(bare(x))).filter((x) => /[\p{L}\d]/u.test(x)), has = new Set(read(now.lines))
  const share = book.map((p) => { const [a, b] = p.of || (p.lists.length ? span(inside(p, [0, p.lines.length])[0]) : [0, p.lines.length - 1]), part = read(p.lines.slice(a, b + 1)); return part.filter((l) => has.has(l)).length / (part.length || 1) }), best = Math.max(...share)
  return best < 0.5 ? -1 : share.indexOf(best)
}
// The number that a part of page k has in the lines that the browser shows now, or 0. All of its entry has to be there, or its link.
function found(book, k, n, now) {
  const page = book[k], has = `[${n}]`, i = page.lines.findIndex((l) => l.includes(has))
  if (i < 0) return 0
  const read = (p) => p.lines.map((l) => tick(bare(l))), a = read(page), b = read(now), round = (p, i) => (p.lists || []).flatMap((l) => l.at).filter(([x, y]) => x <= i && i <= y && y - x < 20).sort((x, y) => x[1] - x[0] - y[1] + y[0])
  const [entry] = round(page, i), [from, to] = entry || [Math.max(0, i - 2), Math.min(a.length - 1, i + 2)], lone = a.indexOf(a[i]) === a.lastIndexOf(a[i])
  // Every line that reads like it, and how much of what stands around it is the same.
  const all = (p, c) => c.flatMap((l, j) => {
    if (l !== a[i]) return []
    let same = 0
    for (let x = from; x <= to; x++) if (a[x] === c[j + x - i]) same++
    const linked = !!entry?.[2] && round(p, j).some((e) => e[2] === entry[2])
    return same > to - from || linked || (!entry && (lone || same >= to - from)) ? [{ j, n: same + (linked ? 100 : 0) }] : []
  })
  const best = (l) => l.filter((x) => x.n === Math.max(...l.map((y) => y.n))), here = best(all(now, b)), own = best(all(page, a))
  if (!here.length) return 0
  // The same words can stand on another page as well, for another thing.
  const twin = !!entry && book.some((p, j) => j !== k && all(p, read(p)).length > 0)
  if ((twin || here.length !== own.length) && viewed(book, now) !== k) return 0
  // Of several that are the same word for word, the one at the same turn.
  const at = here[Math.max(0, Math.min(own.findIndex((x) => x.j === i), here.length - 1))]
  return Number((now.lines[at.j].match(/\[\d+\]/g) || [])[page.lines[i].match(/\[\d+\]/g).indexOf(has)]?.slice(1, -1) || 0)
}
module.exports = { match, step, part, news, inside, together, found, span }
