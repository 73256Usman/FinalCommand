'use strict'
// Lists and tables of websites: what the app compares, counts and adds up by itself, and where it only puts the rows in order.
const test = require('node:test'), assert = require('node:assert/strict')
const { ranked, within, totals, carried } = require('../app/extremes.cjs'), { clock } = require('../app/list-request.cjs')
clock.now = () => new Date(2031, 2, 12, 9)
const T = (...rows) => rows.map((r) => r + ' |'), plain = (x) => x.replace(/[$.()|]/g, '\\$&')
// The app names the row by itself. It does so only where it understood every word of the question.
const names = (page, ask, what, row) => assert.match(ranked(page, ask), new RegExp(`^Compared by the app [^]*\\n- ${what}: .*?: ${plain(row)}(?: \\||;|\\n|$)`), ask)
// It sorts the rows, and whoever reads them chooses. The rows are given in their order.
const sorts = (page, ask, ...rows) => {
  const t = ranked(page, ask); assert.match(t, /^Sorted by the app /, ask)
  assert.deepEqual([...t.matchAll(/^\d+\. (.*)$/gm)].slice(0, rows.length).map(([, l], i) => (l.includes(rows[i]) ? rows[i] : l)), rows, ask)
}
const counts = (page, ask, n) => assert.match(within(page, ask), new RegExp(`^Counted by the app: the number is ${n}\\.`), ask)
// So many rows are inside the limit, and whether all of them are meant is left open.
const finds = (page, ask, n) => assert.match(within(page, ask), new RegExp(`^Counted by the app: ${n} of [^]*Count only those that are what the request asks for\\.`), ask)
const adds = (page, ask, sum) => assert.match(totals(page, ask), new RegExp(`^Added up by the app over [^]*?: sum ${plain(sum)}, `), ask)
const silent = (page, ...asks) => { for (const ask of asks) assert.equal([within(page, ask), totals(page, ask), ranked(page, ask)].join(''), '', ask) }

const stock = T('Tent | Price | Status', 'Fjord 2 | $199 | In stock', 'Oslo 3 | $149 | Sold out', 'Alta 2 | $179 | Only 2 left', 'Bodo 3 | $229 | In stock', 'Moss 1 | $99 | Out of stock')
const hotels = T('Hotel | Stars | Rating | Reviews | Price per night', 'Fjord | 4 | 8.4 | 1,204 | $129', 'Oslo | 5 | 9.1 | 88 | $249', 'Alta | 3 | 7.9 | 2,310 | $99', 'Narvik | 4 | 8.8 | 640 | $189', 'Bodo | 3 | 6.9 | 45 | $79')
const flights = T('Airline | Departs | Duration | Stops | Price', 'Nordair | 06:40 | 9h 35m | Nonstop | $810', 'Blueway | 13:15 | 14h 20m | 1 stop | $420', 'Skylet | 22:05 | 13h 05m | 1 stop | $465', 'Fjordjet | 09:30 | 10h 10m | Nonstop | $780', 'Kiteline | 17:45 | 19h 50m | 2 stops | $390')
const bills = T('Invoice | Due | Amount | Status', 'Harbor power | 3 Mar 2031 | $120.50 | Paid', 'Quay water | 9 Mar 2031 | $44.00 | Open', 'Mill rent | 20 Mar 2031 | $950.00 | Open', 'Moss phone | 25 Mar 2031 | $39.90 | Paid', 'Fern gas | 1 Apr 2031 | $88.00 | Overdue')
const orders = T('Order | Date | Total | Status', '5290 | 28 Feb 2031 | $18.00 | Delivered', '5291 | 2 Mar 2031 | $42.50 | Delivered', '5292 | 5 Mar 2031 | $9.90 | Cancelled', '5293 | 9 Mar 2031 | $77.00 | On its way', '5294 | 11 Mar 2031 | $23.10 | Preparing')
const runs = T('Date | Route | Distance | Time', '2 Mar 2031 | Harbor loop | 5.2 km | 27:10', '4 Mar 2031 | Hill | 8.9 km | 52:41', '6 Mar 2031 | Quay | 3.4 km | 17:55', '11 Mar 2031 | Forest | 12.1 km | 1:09:20', '24 Feb 2031 | Harbor loop | 5.3 km | 28:02')

test('A row is only named where every word of the question is understood', () => {
  names(stock, 'the cheapest tent', 'Price, lowest', 'Moss 1'); names(stock, 'the cheapest tent that is in stock', 'Price, lowest', 'Alta 2')
  names(hotels, 'the cheapest 4 star hotel', 'Price per night, lowest', 'Fjord'); names(hotels, 'which hotel with more than 100 reviews has the best rating?', 'Rating, highest', 'Narvik')
  names(orders, 'which order was the most expensive?', 'Total, highest', '5293'); names(orders, 'my latest order', 'Date, latest', '5294')
  // A pool, the morning and a light bag stand in no column: here the rows are put in order, and that is all.
  sorts(hotels, 'the cheapest hotel with a pool', 'Bodo', 'Alta', 'Fjord'); sorts(flights, 'the cheapest flight that leaves in the morning', 'Kiteline', 'Blueway', 'Skylet', 'Fjordjet', 'Nordair')
  sorts(stock, 'the cheapest tent for families', 'Moss 1', 'Oslo 3', 'Alta 2')
  for (const ask of ['the cheapest hotel with a pool', 'the cheapest flight that leaves in the morning']) assert.match(ranked(ask.includes('hotel') ? hotels : flights, ask), /Use this instead of judging by eye, and take the first one that is what the request asks for:/)
})
test('Limits belong to the column that they are about', () => {
  counts(hotels, 'which hotel costs at most $130 a night?', 3); counts(hotels, 'hotels between $90 and $200', 3); counts(runs, 'runs over 5 km', 4)
  // "Stars" could be a rating as well, but one column is called so.
  counts(hotels, 'which hotels have a rating of at least 8.4?', 3); names(hotels, 'the cheapest hotel with a rating over 8', 'Price per night, lowest', 'Fjord')
  names(hotels, 'the cheapest hotel that has no more than 100 reviews', 'Price per night, lowest', 'Bodo')
  // "At least" asks for no order.
  assert.equal(ranked(hotels, 'which hotels have a rating of at least 8.4?'), ''); assert.equal(ranked(runs, 'how far did I run last week?'), '')
  names(T('Plan | Price | Storage', 'Free | $0 | 5 GB', 'Plus | $9 a month | 200 GB', 'Team | $29 a month | 1 TB', 'Pro | $59 a month | 5 TB'), 'the cheapest plan with at least 500 GB', 'Price, lowest', 'Team')
  finds(flights, 'flights that leave after 2 pm', 2); counts(bills, 'which invoices are due after March 15?', 3)
  const land = T('Country | People', 'World | 8.1 billion', 'Norland | 340 million', 'Suriland | 1.4 billion', 'Birkland | 84 million', 'Fernland | 5.4 million'), more = 'how many countries have more than 100 million people?'
  counts(land, more, 2); assert.match(ranked(land, 'which country has the most people?'), /over 4 rows without "World", which looks like the sum[^]*\n- People, highest: 1\.4 billion: Suriland/)
  counts(T('Country | Population (millions)', 'Norland | 340', 'Suriland | 1,400', 'Birkland | 84', 'Fernland | 5.4'), more, 2)
})
test('The number in the name of a thing is no part of its price', () => {
  sorts(['Nimbus 14 $899', 'Cirrus 13 $649', 'Stratus 9 $1,099', 'Alto 7 $329', 'Nimbus 12 $549'], 'the cheapest phone', '$329: Alto 7', '$549: Nimbus 12', '$649: Cirrus 13', '$899: Nimbus 14', '$1,099: Stratus 9')
  const euros = ['Nimbus 14 899 €', 'Cirrus 13 649 €', 'Stratus 9 1.099 €', 'Alto 7 329 €']
  sorts(euros, 'which phone is the most expensive?', '1.099 €: Stratus 9', '899 €: Nimbus 14', '649 €: Cirrus 13', '329 €: Alto 7'); finds(euros, 'phones under 700 euros', 2)
  names(['Ropes 5 € 10 pieces', 'Bolts 3 € 100 pieces', 'Rings 9 € 12 pieces', 'Straps 7 € 4 pieces'], 'which one is the cheapest?', 'price, lowest', 'Bolts 3 € 100 pieces')
})
test('"In stock", "paid" and "still to pay" are read in the words of the page', () => {
  counts(stock, 'how many tents under $200 are available?', 2); sorts(bills, 'the highest unpaid invoice', 'Mill rent', 'Fern gas', 'Quay water')
  adds(bills, 'how much do I still have to pay?', '$1,082.00'); adds(bills, 'how much have I already paid?', '$160.40')
  names(T('App | Price', 'Fern | Free', 'Moss | $4.99', 'Quay | $1.99', 'Birch | Free', 'Slate | $9.99'), 'the cheapest app that is not free', 'Price, lowest', 'Quay')
})
test('What the page adds up itself, what was cancelled and what cannot be added', () => {
  const cart = T('Item | Price', 'Rope | $20.00', 'Lamp | $35.00', 'Stove | $45.00', 'Mat | $12.00', 'Shipping | $4.90', 'Total | $116.90')
  for (const ask of ['how much is it altogether?', 'how much do the things cost without shipping?']) assert.match(totals(cart, ask), /sum \$112\.00, [^]*\nThe page itself says: Shipping \$4\.90; Total \$116\.90\. Use this instead/, ask)
  assert.match(totals(orders, 'how much did I spend in March?'), /over 3 rows with "March", without the 1 "Cancelled"\. [^]*sum \$142\.60, [^]*\nWith these as well:\n[^\n]*sum \$152\.50/)
  adds(runs, 'the average distance of my runs', '34.9 km'); assert.equal(totals(runs, 'average time between two runs'), '')
})
test('The second one, the newest one, the longest one: each goes by its own measure', () => {
  const second = ranked(stock, 'the second cheapest tent'); assert.match(second, /take the second one that is what the request asks for:\n1\. \$99: Moss 1[^\n]*\n2\. \$149: Oslo 3/)
  assert.match(ranked(hotels, 'the two cheapest hotels'), /Price per night, lowest: \$79: Bodo[^;]*; \$99: Alta/)
  // A run is long by its way or by its time, and never by its day.
  const long = ranked(runs, 'what was my longest run?'); assert.match(long, /\nBy Distance, highest first:\n1\. 12\.1 km: 11 Mar 2031[^]*\nBy Time, longest first:\n1\. 1:09:20: /); assert(!/By Date/.test(long))
  const jobs = T('Role | Place | Pay | Posted', 'Cook | Porto | $21 an hour | 3 days ago', 'Driver | Ulm | $24 an hour | today', 'Gardener | Porto | $19 an hour | 2 weeks ago', 'Baker | Bern | $26 an hour | yesterday', 'Painter | Porto | $23 an hour | 5 days ago')
  sorts(jobs, 'the newest job', 'Driver', 'Baker', 'Cook', 'Painter', 'Gardener'); assert.match(ranked(jobs, 'the newest job'), /by Posted, newest first\./)
  // The best price is the lowest one, and the best pay is the highest.
  sorts(jobs, 'the best paid job as a cook or baker', 'Baker', 'Cook'); sorts(flights, 'which flight has the best price?', 'Kiteline', 'Blueway')
  sorts(flights, 'which flight has the fewest stops?', 'Nordair', 'Fjordjet', 'Blueway', 'Skylet', 'Kiteline')
  const week = T('Day | High | Low | Rain', 'Mon | 8° | -2° | 10%', 'Tue | 11° | 3° | 80%', 'Wed | 6° | -5° | 0%', 'Thu | 9° | 1° | 45%', 'Fri | 13° | 4° | 20%'), cold = ranked(week, 'which day is the coldest?')
  assert.match(cold, /\nBy High, lowest first:\n1\. 6°: Wed[^]*\nBy Low, lowest first:\n1\. -5°: Wed/); assert(!/By Rain/.test(cold))
})
test('An entry of two rows is one entry, and "today" is not "of all time"', () => {
  const news = [['Birds of the harbor', 'fern', 212, 'kite', 3, 45], ['How bridges sing', 'moss', 98, 'slate', 5, 130], ['A map of old mills', 'quay', 341, 'vela', 9, 88], ['Why ropes break', 'reed', 57, 'birch', 1, 12], ['Small boats, big waves', 'alta', 130, 'moss', 2, 61]]
    .flatMap(([title, site, points, by, hours, said], i) => [`${i + 1}. | upvote[${i * 6 + 11}] | ${title}[${i * 6 + 12}] ( ${site}.example[${i * 6 + 13}] ) |`, `| ${points} points by ${by}[${i * 6 + 14}] ${hours} hour${hours > 1 ? 's' : ''} ago[${i * 6 + 15}] | ${said} comments[${i * 6 + 16}] |`])
  sorts(news, 'which story has the most comments?', 'How bridges sing', 'A map of old mills', 'Small boats'); sorts(news, 'which story has the most points?', 'A map of old mills', 'Birds of the harbor'); finds(news, 'which stories have more than 100 points?', 3)
  const projects = [['kite / harbor-map', 'Python', '12,400', 310, 88], ['moss / rope-kit', 'Rust', '3,100', 45, 412], ['vela / tide-clock', 'Go', '25,900', '1,020', 131], ['slate / fern-ui', 'TypeScript', '8,700', 260, 240]].flatMap(([name, by, all, forks, now], i) => [`${name}[${i + 1}]`, `${by} | ${all} stars | ${forks} forks | ${now} stars today`])
  sorts(projects, 'which project got the most stars today?', 'moss / rope-kit', 'slate / fern-ui', 'vela / tide-clock', 'kite / harbor-map'); sorts(projects, 'which project has the most stars?', 'vela / tide-clock', 'kite / harbor-map', 'slate / fern-ui', 'moss / rope-kit')
})
// The cards of a shop: which lines belong to each of them, the page tells itself.
const cards = (...all) => { const lines = ['# Tents'], at = []; for (const c of all) { at.push([lines.length, lines.length + c.length - 1, 0]); lines.push(...c) } return [[...lines, 'Help[90]'], [at]] }
const best = ([lines, at], ask, end) => { const t = ranked(lines, ask, [], at); assert(t.includes(end), `${ask}\n${t}`) }
test('The price of a card belongs to the name on the same card, above it or below it', () => {
  const goods = [['Fjord 2', '$199'], ['Oslo 3', '$149'], ['Alta 2', '$179'], ['Moss 1', '$99'], ['Birch 4', '$229']], buy = (i) => `[${20 + i}] button "Add to cart"`
  for (const card of [([n, p], i) => [p, `${n}[${10 + i}]`, buy(i)], ([n, p], i) => [`${n}[${10 + i}]`, p, buy(i)], ([n, p], i) => [`## ${p}`, n, 'New', buy(i)], ([n, p], i) => [n, p, n, p, buy(i)]]) {
    const shop = cards(...goods.map(card))
    best(shop, 'the cheapest tent', '\n- price, lowest: $99: Moss 1, '); best(shop, 'the cheapest tent', '(its button: [23] "Add to cart")'); best(shop, 'the most expensive tent', '\n- price, highest: $229: Birch 4, ')
    assert.match(within(shop[0], 'how many tents cost under $180?', [], shop[1]), /^Counted by the app: the number is 3\. Of 5 rows, 3 have price under \$180: Oslo 3, [^]*Alta 2, [^]*Moss 1, /)
  }
  // Two names were cut to the same words, and the whole ones stand elsewhere on their cards.
  best(cards(['(picture: The Harbor at dawn, a print)[1]', 'The Harbor at ...[2]', '$19'], ['(picture: The Harbor at night, a print)[3]', 'The Harbor at ...[4]', '$12'], ['(picture: Old mills)[5]', 'Old mills[6]', '$25'], ['(picture: Bridges)[7]', 'Bridges[8]', '$22']), 'the cheapest print', '1. $12: (picture: The Harbor at night, a print)')
})
test('What a thing costs now counts, in the money of any country', () => {
  best(cards(['Fjord 2', '-20% $249 $199'], ['Oslo 3', '$190'], ['Alta 2', '-50% $320 $160'], ['Moss 1', '$185'], ['Birch 4', '-10% $300 $270']), 'the cheapest tent', 'price, lowest: $160: Alta 2')
  best(cards(['Fjord 2', 'Previous price $249', '$199'], ['Oslo 3', '$190'], ['Alta 2', 'Previous price $320', '$160'], ['Moss 1', '$185'], ['Birch 4', '$270']), 'the cheapest tent', 'price, lowest: $160: Alta 2')
  for (const p of [(n) => `Rs. ${n}`, (n) => `₹${n}`, (n) => `R$ ${n}`, (n) => `${n} Kč`, (n) => `${n} zł`, (n) => `CHF ${n}`, (n) => `₺${n}`, (n) => `₩${n}`]) best(cards(['Fjord 2', p('1,999')], ['Oslo 3', p('1,490')], ['Alta 2', p('1,790')], ['Moss 1', p('990')], ['Birch 4', p('2,290')]), 'the cheapest tent', `price, lowest: ${p('990')}: Moss 1`)
  // "5 audio tracks" is no price in Australian dollars.
  const tours = cards(['Harbor tour', '5 audio tracks'], ['Hill walk', '3 audio tracks'], ['Old mills', '9 audio tracks'], ['Bridges', '7 audio tracks']); assert.equal(ranked(tours[0], 'the cheapest tour', [], tours[1]), '')
})
test('Stars, and ages in words', () => {
  const rated = cards(['Fjord 2', '★ 4.2 (88)', '$199'], ['Oslo 3', '★ 4.9 (12)', '$149'], ['Alta 2', '★ 3.8 (240)', '$179'], ['Moss 1', '★ 4.4 (31)', '$99'], ['Birch 4', '★ 4.6 (57)', '$229'])
  best(rated, 'which tent has the best rating?', 'rating, highest: 4.9: Oslo 3'); best(rated, 'the cheapest tent with a rating over 4.3', 'price, lowest: $99: Moss 1')
  const posts = cards(['Harbor lights', 'by Yara', 'just now'], ['Hill walk', 'by Orin', '2 hours ago'], ['Old mills', 'by Pell', 'yesterday'], ['Bridges', 'by Suri', '5 minutes ago'], ['Birds', 'by Vela', '3 days ago'])
  best(posts, 'the newest post', '\n1. 0 minutes: Harbor lights'); best(posts, 'which post was added most recently?', '\n1. 0 minutes: Harbor lights'); best(posts, 'the oldest post', '\n1. 3 days: Birds')
})
test('An arrow in front of a number is its sign, and "24h" is the name of a column', () => {
  const rows = ['Kite | $12 | ▲ 4.1% | ▼ 8.0%', 'Moss | $3 | ▼ 9.8% | ▲ 2.5%', 'Birch | $40 | ▲ 7.2% | ▲ 1.1%', 'Slate | $5 | ▼ 0.4% | ▼ 3.3%', 'Fern | $7 | ▲ 0.3% | ▲ 9.4%']
  for (const head of ['Coin | Price | 24h | 7d', 'Coin | Price | 24h % | 7d %', 'Coin | Price | Change (24h) | Change (7d)']) {
    const coins = T(head, ...rows)
    sorts(coins, 'which coin has gained the most in the last 24 hours?', 'Birch', 'Kite', 'Fern', 'Slate', 'Moss'); sorts(coins, 'which coin has lost the most in the last 24 hours?', 'Moss', 'Slate', 'Fern', 'Kite', 'Birch')
    sorts(coins, 'the biggest gainer over the last 7 days', 'Fern', 'Moss', 'Birch', 'Slate', 'Kite'); sorts(coins, 'the biggest loser today', 'Moss', 'Slate', 'Fern', 'Kite', 'Birch'); names(coins, 'the cheapest coin', 'Price, lowest', 'Moss')
  }
  // With both arrows around a number, people vote.
  sorts(T('Post | Votes', 'Harbor lights | ▲ 12 ▼', 'Hill walk | ▲ 88 ▼', 'Old mills | ▲ 5 ▼', 'Bridges | ▲ 41 ▼'), 'which post got the most votes this week?', 'Hill walk', 'Bridges', 'Harbor lights', 'Old mills')
})
test('Nothing is said where the list does not answer', () => {
  silent(orders, 'what is the status of order 5292?', 'which orders are from this week?'); silent(stock, 'which tents are not available?', 'do they sell chairs?'); silent(hotels, 'where is the hotel Oslo?', 'book the hotel Fjord')
  // The number of an order is none of its values.
  assert(!/Order/.test(ranked(orders, 'which order was the most expensive?')))
})
test('Long lists are compared at once', () => {
  const many = T('Item | Weight | Price', ...Array.from({ length: 3000 }, (_x, i) => `Item ${i + 1}b | ${(i * 37) % 900} g | $${10 + ((i * 7919) % 4000)}`)), from = Date.now()
  assert.match(ranked(many, 'which item is the cheapest?'), /over 3000 rows/); assert(Date.now() - from < 5000)
})
test('Boxes around the cards: a hotel has its name beside its rooms, and a shelf has none', () => {
  const [lines, [at]] = cards(['### Fjord 2', '$199'], ['### Oslo 3', '$149'], ['### Alta 2', '$179'], ['### Moss 1', '$99'], ['### Birch 4', '$229'], ['### Bodo 3', '$209'], ['### Narvik 2', '$159'], ['### Kiruna 1', '$89']), shelf = [0, 2, 4, 6].map((i) => [at[i][0], at[i + 1][1], 0])
  for (const lists of [[at, shelf], [shelf, at]]) { const t = ranked(lines, 'the cheapest tent', [], lists); assert.match(t, /over 8 rows/); assert.match(t, /\$89: Kiruna 1/); assert.doesNotMatch(t, /under "/) }
  const page = ['# Hotels'], rooms = [], hotels = []
  for (const [name, ...all] of [['Hotel Fjord', 129, 189], ['Hotel Oslo', 149, 209], ['Hotel Alta', 79, 139], ['Hotel Bodo', 99, 169]]) { const from = page.push('## ' + name) - 1; page.push('Free breakfast'); all.forEach((n, i) => rooms.push([page.push('### ' + ['Small room', 'Large room'][i]) - 1, page.push('$' + n) - 1, 0])); hotels.push([from, page.length - 1, 0]) }
  const t = ranked(page, 'the cheapest room', [], [hotels, rooms]); assert.match(t, /over 8 rows/); assert.match(t, /1\. \$79: Small room, under "Hotel Alta"\n2\. \$99: Small room, under "Hotel Bodo"/)
})
test('Two lists of one page stay two, the row for all together is none of either, and a table is no second list beside itself', () => {
  const season = [['Yara[1]', '71 games', 'Damage 241', '2.27 KDA', '47%'], ['Orin[2]', '54 games', 'Damage 226', '3.34 KDA', '58%'], ['Pell[3]', '51 games', 'Damage 259', '2.92 KDA', '61%'], ['Suri[4]', '39 games', 'Damage 208', '4.16 KDA', '66%']], all = ['All', '640 games', 'Damage 204', '2.61 KDA', '53%']
  const page = ['# Kite 00'], lists = [], put = (head, ...rows) => { page.push('### ' + head); lists.push(rows.map((r) => { const from = page.length; page.push(...r); return [from, page.length - 1, 0] })) }
  put('Most played heroes', all, ...season); put('Recently played with', ['Cafe Tide[5]', '3 games', '33%'], ['Kiruna 1[6]', '2 games', '100%'], ['Fjord 2[7]', '2 games', '50%'], ['Nordair[8]', '2 games', '0%'])
  for (const ask of ['which hero is played the most?', 'which champion does this player play the most?']) assert.match(ranked(page, ask, [], lists), /over 4 rows without "All", which stands for all of them together[^]*\n(?:1\. |- game, highest: )71 games: Yara/, ask)
  assert.match(ranked(page, 'who did this player recently play with the most?', [], lists), /over 4 rows[^]*\n(?:1\. |- game, highest: )3 games: Cafe Tide/)
  // Here every entry is one line, which is the row of a table for the app, and a button.
  const rows = ['### Most played heroes'], told = [all, ...season].map(([name, games, ...more]) => { const from = rows.length; rows.push(`${name}, ${more[0]} | ${more[1]} | ${more[2]}, ${games}`, `[${9 + from}] button "Follow" for "${name}"`); return [from, rows.length - 1, 0] })
  assert.match(ranked(rows, 'which hero is played the most?', [], [told]), /^Compared by the app over 4 rows without "All"[^]*\n- game, highest: 71 games: Yara/)
})
test('"And the most expensive one?" still means the red ones of the question before it', () => {
  const list = T('Lamp | Colour | Price | Weight', ...[['Fjord 2', 'red', 48, 310], ['Oslo 3', 'blue', 129, 900], ['Alta 2', 'red', 75, 450], ['Bergen 4', 'green', 210, 1200], ['Kiruna 1', 'blue', 39, 220], ['Narvik 2', 'red', 64, 500], ['Bodo 3', 'green', 19, 150], ['Senja 5', 'blue', 88, 640], ['Molde 2', 'red', 22, 180], ['Hamar 2', 'green', 95, 700]].map(([n, c, p, w]) => `${n} | ${c} | $${p} | ${w} g`))
  const red = 'What is the cheapest red lamp on halden.example/lamps?', now = (want, ...asks) => { const on = carried(list, want, asks); return on ? [within, totals, ranked].map((f) => f(list, on.want)).filter(Boolean).join('\n') + '\n| ' + on.besides : '' }
  for (const [want, says, besides, ...asks] of [
    ['And which one is the most expensive?', /^Compared by the app over 4 rows with "red"\. Use this[^]*\n- Price, highest: \$75: Alta 2 /, /Price, highest: \$210: Bergen 4 /, red], ['And the second cheapest?', /over 4 rows with "red", by Price, lowest first[^]*\n2\. \$48: Fjord 2 /, /\$19: Bodo 3 [^\n]*; \$22: Molde 2 /, red],
    ['How many of them cost more than $50?', /^Counted by the app: the number is 2\./, /the number is 6\./, red], ["What's the average price?", /over 4 rows with "red"[^]*average \$52\.25/, /average \$78\.90/, red],
    // The request in between was about a single lamp, or had no such words.
    ['And the lightest?', /over 4 rows with "red"[^]*- Weight, lowest: 180 g: Molde 2 /, /Weight, lowest: 150 g: Bodo 3 /, 'And which one is the most expensive?', red], ['And the most expensive?', /over 4 rows with "red"[^]*- Price, highest: \$75: Alta 2 /, /\$210: Bergen 4 /, 'What does the Oslo 3 cost?', red],
    ['And the most expensive?', /over 6 rows with "Price under \$80"[^]*- Price, highest: \$75: Alta 2 /, /not only about "under \$80", over 10 rows: Price, highest: \$210: Bergen 4 /, 'Which lamp under $80 is the heaviest?'],
    // One of two kinds, two limits, and a new limit in the place of the one before.
    ['And the most expensive?', /over 7 rows with "red" or "blue"[^]*- Price, highest: \$129: Oslo 3 /, /not only about "red" or "blue", over 10 rows: Price, highest: \$210: Bergen 4 /, 'What is the cheapest red or blue lamp?'],
    ['And which one is the lightest?', /over 5 rows with "Price at most \$100" and "Price at least \$40"[^]*- Weight, lowest: 310 g: Fjord 2 /, /Weight, lowest: 150 g: Bodo 3 /, 'How many lamps cost between $40 and $100?'],
    ['And over $60?', /^Counted by the app: the number is 2\. Of 4 rows with "red", /, /over 10 rows: the number is 6\./, 'How many red lamps are over $70?'],
  ]) { const [one, all] = now(want, ...asks).split('\n| '); assert.match(one, says, want); assert.match(all, /^If the question is about the whole list and not only about "[^\n]+", over 10 rows: /, want); assert.match(all, besides, want) }
  // "And the blue ones?" is the same question about others. Blue takes the place of red, which is a colour as well, and what else was asked for stays.
  const other = (want, ...asks) => { const on = carried(list, want, asks); return on ? [within, totals, ranked].map((f) => f(list, on.want)).filter(Boolean).join('\n') : '' }
  for (const [want, says, ...asks] of [
    ['And the blue ones?', /^Compared by the app over 3 rows with "blue"\. Use this[^]*\n- Price, lowest: \$39: Kiruna 1 /, red], ['What about green or blue?', /over 6 rows with "green" or "blue", by Price, lowest first[^]*\n1\. \$19: Bodo 3 /, red], ['And in green?', /over 3 rows with "green"[^]*highest: 1200 g: Bergen 4 /, 'Which lamp is the heaviest?'],
    ['And blue?', /^Counted by the app: the number is 2\. Of 3 rows with "blue", 2 have Price over \$50/, 'How many red lamps cost more than $50?'], ['And the red ones?', /over 4 rows with "red", by Price, lowest first/, 'What is the cheapest lamp that is not green?'],
    // Two of them one after the other.
    ['And the most expensive one?', /over 3 rows with "blue"[^]*highest: \$129: Oslo 3 /, 'And the blue ones?', red], ['And the blue ones?', /over 3 rows with "blue"[^]*highest: \$129: Oslo 3 /, 'And the most expensive one?', red],
  ]) assert.match(other(want, ...asks), says, want)
  for (const [want, ...asks] of [['And the blue ones?', 'Do they ship lamps to Norway?'], ['And the Oslo 3?', red], ['And the purple ones?', red], ['What about shipping?', red]]) assert.equal(other(want, ...asks), '', want)
  // These want a list, a value of each or a step, and not the cheapest blue one.
  for (const want of ['Which of them are blue?', 'And which ones are blue?', 'Show me the blue ones', 'And the names of the blue ones?', 'And what do the blue ones weigh?', 'Are there any blue ones?', 'And open the blue one']) assert.equal(carried(list, want, [red]), null, want)
  // "And the tents?" may still mean the red ones. Then the same is said over all of them as well.
  const kinds = T('Name | Kind | Colour | Price', 'Fjord 2 | lamp | red | $48', 'Oslo 3 | tent | blue | $129', 'Alta 2 | tent | red | $75', 'Kiruna 1 | lamp | blue | $39', 'Bodo 3 | tent | green | $19', 'Senja 5 | tent | red | $88', 'Molde 1 | lamp | red | $22')
  for (const [want, says, besides, ask] of [
    ['And the tents?', /over 2 rows with "red" and "tents"[^]*lowest: \$75: Alta 2 /, /^If the question is about all with "tents" and not only about "red", over 4 rows: Price, lowest: \$19: Bodo 3 /, 'What is the cheapest red lamp?'],
    ['And the tents?', /^Counted by the app: the number is 1\. Of 2 rows with "red" and "tents", 1 has Price over \$80/, /^If[^\n]* over 4 rows: the number is 2\. Of 4 rows with "tents", 2 have Price over \$80$/, 'How many red lamps cost more than $80?'],
    ['And the tents?', /over 4 rows with "tents", by Price, lowest first/, /^$/, 'What is the cheapest lamp?'],
  ]) { const on = carried(kinds, want, [ask]); assert.match([within, totals, ranked].map((f) => f(kinds, on.want)).filter(Boolean).join('\n'), says, want); assert.match(on.besides, besides, want) }
  // A month is one only with its "in", and "in total" is a sum, but for "how many" all of them.
  const orders = T('Date | Thing | Colour | Price', '2026-04-03 | Lamp | red | $48', '2026-04-12 | Tent | blue | $129', '2026-04-28 | Rope | red | $75', '2026-05-02 | Lamp | blue | $39', '2026-05-09 | Bag | red | $64', '2026-05-17 | Tent | blue | $319', '2026-06-04 | Lamp | blue | $22'), may = 'What is the most expensive order in May?'
  for (const [want, says, besides, ...asks] of [
    ['And the cheapest one?', /over 3 rows with "May"[^]*lowest: \$39: 2026-05-02 /, /not only about "May", over 7 rows: Price, lowest: \$22: 2026-06-04 /, may], ['And how much is it in total?', /over 3 rows with "May"[^]*sum \$422/, /over 7 rows: - Price: sum \$696/, may],
    ['And in April?', /over 3 rows with "April"[^]*highest: \$129: 2026-04-12 /, /^$/, may], ['What about June?', /over 1 row with "June"[^]*sum \$22/, /^$/, 'How much did I spend in May?'], ['And April and May?', /over 6 rows with "April and May"[^]*sum \$674/, /^$/, 'How much did I spend in June?'], ['And the red ones?', /over 1 row with "May" and "red"/, /^If the question is about all with "red" and not only about "May", over 3 rows: - Price: sum \$187/, 'How much did I spend in May?'],
    ['And the cheapest one?', /over 4 rows with "Date at most May 10" and "Date at least April 10"[^]*lowest: \$39: 2026-05-02 /, /over 7 rows: Price, lowest: \$22: /, 'What is the most expensive order between April 10 and May 10?'],
  ]) { const on = carried(orders, want, asks); assert.match([within, totals, ranked].map((f) => f(orders, on?.want || want)).filter(Boolean).join('\n'), says, want); assert.match(on.besides, besides, want) }
  assert.equal(carried(orders, 'How many are there in total?', [may]), null)
  // Its own words, all of them, and requests that leave nothing out.
  for (const [want, ...asks] of [['And the cheapest blue one?', red], ['And the most expensive of all?', red], ['Which is the heaviest of the whole list?', red], ['And the most expensive?', 'What is the cheapest lamp there?'], ['And the most expensive?', 'What does the Oslo 3 cost?'], ['And the most expensive?'], ['And how many are over $50?', 'How many lamps are under $50?']]) assert.equal(now(want, ...asks), '', want)
  assert.match(now('And the most expensive?', 'What is the cheapest lamp that is not green?'), /^Sorted by the app over 10 rows[^\n]* take the first one that is what the request asks for:\n1\. \$210: Bergen 4 /)
})
test('A list that goes on tells the first one only in the order that it has', () => {
  const list = T('# | Firm | Worth | Today', '1 | Kiruna | $512 M | 1.2 %', '2 | Fjord | $431 M | -0.4 %', '3 | Nordair | $388 M | 3.1 %', '4 | Skylet | $275 M | -2.2 %', '5 | Bergen | $260 M | 0.8 %', '6 | Vesper | $214 M | -0.1 %'), end = [{ name: 'Next', line: list.length, ref: 1 }]
  assert.match(ranked(list, 'which firm is worth the most?', end), /The list goes on, but it is sorted by this\. Use this[^\n]*\n- Worth, highest: \$512 M: 1 \| Kiruna/)
  for (const ask of ['which firm gained the most today?', 'which firm lost the most today?', 'which firm grew the most?', 'which firm is worth the least?', 'which firm is the biggest?']) { assert.equal(ranked(list, ask, end), '', ask); assert.match(ranked(list, ask), /over 6 rows/, ask) }
})
