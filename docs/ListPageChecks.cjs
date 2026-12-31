'use strict'
// Lists of websites that go over several pages: which part of a page is the list, what a press on its button has done to it, and one text out of all its pages.
const test = require('node:test'), assert = require('node:assert/strict')
const { match, step, part, news, together, found, span } = require('../app/list-pages.cjs'), { ranked } = require('../app/extremes.cjs')
// A page of a shop, as the browser reads it. goods: [name, price, the number of its link]. add: lists that stand below the goods.
function page(goods, { head = ['# Tents', 'Help[1]'], foot = ['[90] button "Next"', 'About us[91]'], from = 2, way = 'LI UL', add = [] } = {}) {
  const lines = [...head], at = [], lists = [{ way, kind: ['card'], cards: true, at }]
  let n = from
  for (const [name, price, link = 0] of goods) { at.push([lines.length, lines.length + 2, link]); lines.push(`${name}[${n++}]`, price, `[${n++}] button "Add to cart"`) }
  for (const names of add) { lines.push('## You may also like'); lists.push({ way: 'DIV SECTION', kind: [], cards: false, at: names.map((x) => [lines.push(`${x}[${n++}]`) - 1, lines.length - 1, 0]) }) }
  lines.push(...foot)
  return { url: 'http://shop.test/tents', title: 'Tents', lines, no: lines.map((l) => /^\[\d+\] button "(?:Next|Load more)"/.test(l)), lists }
}
const next = (p) => ({ line: p.lines.findIndex((l) => /"Next"/.test(l)), turned: true }), more = (p) => ({ line: p.lines.findIndex((l) => /"Load more"/.test(l)) })
// The pages one after the other, the way the browser puts them together.
function book(first, ...later) {
  const all = [first]
  for (const now of later) { const was = all.at(-1), did = step(was, now, next(was)); assert.equal(did?.how, 'next'); const root = all.length < 2 ? did.list : did.list === was.list ? was.root : match(did.list, was, first); all.push({ ...now, list: did.to, root, at: span(root)[1], of: part(now, did.to, was) }) }
  return all
}
const text = (all) => together(all, all.length > 1, (p) => p.no)
const one = page([['Fjord 2', '$199', 11], ['Oslo 3', '$149', 12], ['Alta 2', '$179', 13]]), two = page([['Moss 1', '$99', 14], ['Birch 4', '$229', 15], ['Bodo 3', '$209', 16]], { from: 5 }), three = page([['Narvik 2', '$159', 17], ['Kiruna 1', '$89', 18]])

test('A press on the button brings other entries, or more of them, or nothing', () => {
  assert.equal(step(one, two, next(one)).how, 'next'); assert.equal(step(one, one, next(one)), null)
  const some = { foot: ['[90] button "Load more"'] }, few = page([['Fjord 2', '$199'], ['Oslo 3', '$149'], ['Alta 2', '$179']], some), many = page([['Fjord 2', '$199'], ['Oslo 3', '$149'], ['Alta 2', '$179'], ['Moss 1', '$99'], ['Birch 4', '$229']], some)
  assert.equal(step(few, many, more(few)).how, 'grown')
  // How long an offer still goes is no news, and neither are prices that go up and down while the page says that it is still the same one.
  const clock = (t) => page([['Fjord 2', `$199, ends in 02:13:${t}`], ['Oslo 3', `$149, ends in 01:02:${t}`], ['Alta 2', `$179, ends in 03:44:${t}`]])
  assert.equal(step(clock('09'), clock('05'), next(clock('09'))), null)
  const stocks = (...n) => page(['Fjord ropes and tents', 'Oslo boats and sails', 'Alta lamps and stoves'].map((x, i) => [x, `$${n[i]} a share`])), a = stocks(199, 149, 179)
  assert.equal(step(a, stocks(201, 148, 181), { ...next(a), quiet: true }).how, 'same')
  // The entries are gone, for example because the site asks for a sign-in instead.
  assert.equal(step(one, { ...one, lines: ['# Sign in'], no: [false], lists: [] }, next(one)).how, 'gone')
})
test('Where several lists change, the one at the button is the one that goes on', () => {
  const first = page([['Fjord 2', '$199'], ['Oslo 3', '$149'], ['Alta 2', '$179']], { add: [['Rope', 'Lamp', 'Stove']] }), then = page([['Moss 1', '$99'], ['Birch 4', '$229'], ['Bodo 3', '$209']], { add: [['Mat', 'Pegs', 'Pan']] })
  const at = (p, l) => p.lines.findIndex((x) => x.startsWith(l))
  assert.equal(step(first, then, next(first)).list.way, 'DIV SECTION')
  // Here the button stands between the goods and what else one may like.
  const move = (p) => { const i = at(p, '## You'), lines = [...p.lines]; lines.splice(i, 0, '[89] button "Next"'); return { ...p, lines, no: lines.map((l) => /"Next"/.test(l)), lists: p.lists.map((l) => ({ ...l, at: l.at.map(([a, b, x]) => (a < i ? [a, b, x] : [a + 1, b + 1, x])) })) } }
  const [p, q] = [first, then].map(move); assert.equal(step(p, q, { line: at(p, '[89]'), turned: true }).list.way, 'LI UL')
})
test('All pages become one text, and every number in it tells its page', () => {
  const g = text(book(one, two, three)), tents = g.lines.filter((l) => /^[A-Z][a-z]+ \d\[/.test(l))
  assert.deepEqual(tents, ['Fjord 2[1002]', 'Oslo 3[1004]', 'Alta 2[1006]', 'Moss 1[2005]', 'Birch 4[2007]', 'Bodo 3[2009]', 'Narvik 2[3002]', 'Kiruna 1[3004]'])
  // The words around the list are there a single time, and the button that turned the pages is gone.
  for (const l of ['# Tents', 'Help[1001]', 'About us[1091]']) assert.equal(g.lines.filter((x) => x === l).length, 1, l)
  assert(!g.lines.some((l) => /"Next"/.test(l))); assert.equal(g.lines.at(-1), 'About us[1091]'); assert.equal(g.lists[0].at.length, 8)
  assert.match(ranked(g.lines, 'the cheapest tent', [], g.lists.map((l) => l.at)), /over 8 rows\. [^]*price, lowest: \$89: Kiruna 1, \$89 \(its button: \[3005\] "Add to cart"\)/)
  // A single page keeps its numbers.
  assert.equal(text([one]).lines[2], 'Fjord 2[2]')
})
test('An entry that stands on two pages counts once', () => {
  // The new thing at the top has moved the last one of page 1 on to page 2, or it is an advert that every page has.
  const again = page([['Alta 2', '$179', 13], ['Moss 1', '$99', 14], ['Birch 4', '$229', 15]]); assert.equal(text(book(one, again)).lists[0].at.length, 5)
  // Two things with the same words are two where nothing says that they are the same.
  const plain = (...l) => page(l.map(([a, b]) => [a, b])), rope = text(book(plain(['Rope', '$5'], ['Lamp', '$9'], ['Stove', '$45']), plain(['Pan', '$12'], ['Rope', '$5'], ['Mat', '$8']))); assert.equal(rope.lists[0].at.length, 6)
  // On some sites every page begins with the last entry of the one before.
  const laps = text(book(plain(['Rope', '$5'], ['Lamp', '$9'], ['Stove', '$45']), plain(['Stove', '$45'], ['Pan', '$12'], ['Mat', '$8']), plain(['Mat', '$8'], ['Pegs', '$3'], ['Cup', '$4']))); assert.equal(laps.lists[0].at.length, 7)
})
test('A heading that only the later page has comes with its list', () => {
  const games = (day, a, b) => page([[a, '2:1'], [b, '0:0'], ['Birch', '3:3']], { head: ['# Games', `## Matchday ${day}`] }), g = text(book(games(12, 'Fjord', 'Oslo'), games(13, 'Alta', 'Moss')))
  assert(g.lines.indexOf('## Matchday 13') > g.lines.indexOf('Oslo[1004]') && g.lines.indexOf('## Matchday 13') < g.lines.indexOf('Alta[2002]'), g.lines.join('\n'))
})
test('Where the page does not tell its entries, what both pages share stands around the list', () => {
  const plain = (...l) => ({ title: 'Notes', lines: ['# Notes', 'Write one[1]', ...l, '[90] button "Next"', 'About us[91]'], no: [false, false, ...l.map(() => false), true, false], lists: [] })
  const a = plain('Birds of the harbor', 'by Yara', 'Old mills', 'by Orin'), b = plain('Hill walk', 'by Pell', 'Bridges', 'by Suri', 'Boats', 'by Vela'), n = news(a, b, 6)
  assert.deepEqual([n.from, n.to, n.at, n.kept], [2, 7, 5, false]); assert.deepEqual(n.fresh, ['Hill walk', 'by Pell', 'Bridges', 'by Suri', 'Boats', 'by Vela'])
  const grown = plain('Birds of the harbor', 'by Yara', 'Old mills', 'by Orin', 'Hill walk', 'by Pell'); assert.equal(news(a, grown, 6).kept, true)
  assert.equal(news(a, a, 6), null)
  // Some tables draw the names of their columns once more when somebody scrolls: that is nothing new.
  const table = plain('| Name | Price |', '| Rope | $5 |', '| Lamp | $9 |'), twice = { ...table, lines: [...table.lines, '| Name | Price |'], no: [...table.no, false] }; assert.equal(news(table, twice), null)
  // A counter that goes on is nothing new either. Where the page says that it shows another part now, a single row with another number is that part.
  const row = (n) => plain(`Row ${n}`); assert.equal(news(row(1), row(2), 3), null); assert.deepEqual(news(row(1), row(2), 3, true).fresh, ['Row 2'])
})
test('A number of the whole list leads back to the part that it stands for', () => {
  // Meanwhile the numbers of page 2 are other ones, because something else has opened above the list.
  const all = book(one, two), now = page([['Moss 1', '$99', 14], ['Birch 4', '$229', 15], ['Bodo 3', '$209', 16]], { from: 30 })
  assert.equal(found(all, 1, 7, now), 32); assert.equal(found(all, 1, 8, now), 33)
  // Page 1 is in view, or the entry is gone: then nothing is pressed.
  assert.equal(found(all, 1, 7, one), 0); assert.equal(found(all, 1, 7, page([['Moss 1', '$99', 14], ['Bodo 3', '$209', 16]])), 0); assert.equal(found(all, 1, 66, now), 0)
  // The same words on both pages, for two things: only the page in view tells which one it is.
  const [p, q] = [[['Rope', '$5'], ['Lamp', '$9'], ['Stove', '$45']], [['Rope', '$5'], ['Pan', '$12'], ['Mat', '$8']]].map((l) => page(l)), ropes = book(p, q)
  assert.equal(found(ropes, 1, 2, q), 2); assert.equal(found(ropes, 1, 2, p), 0); assert.equal(found(ropes, 0, 2, p), 2)
})
