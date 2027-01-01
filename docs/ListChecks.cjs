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
const counts = (page, ask, n, lists) => assert.match(within(page, ask, [], lists), new RegExp(`^Counted by the app: the number is ${n}\\.`), ask)
// So many rows are inside the limit, and whether all of them are meant is left open.
const finds = (page, ask, n) => assert.match(within(page, ask), new RegExp(`^Counted by the app: ${n} of [^]*Count only those that are what the request asks for\\.`), ask)
const adds = (page, ask, sum) => assert.match(totals(page, ask), new RegExp(`^Added up by the app over [^]*?: sum ${plain(sum)}, `), ask)
// The row that the app names, or the one that it puts first.
const top = (text, key) => text.split('\n').find((l) => (text.startsWith('Sorted') ? /^1\. / : key).test(l)) || ''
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
  assert.match(totals(T('Item | Price', 'Review copy of a book | $20', 'Lamp | $35', 'Review copy of a film | $15', 'Rope | $12', 'Mat | $40'), 'how much did I spend on review copies in total?'), /\nThe same over the 2 rows with "review" and "copies" [^\n]*\n- Price: sum \$35, /)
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
test('Of an old and a new price the new one counts, however the shop writes them', () => {
  const goods = [['Fjord 2', 100, 60], ['Oslo 3', 0, 80], ['Bodo 3', 0, 70], ['Alta 2', 200, 150], ['Moss 1', 0, 90], ['Birch 4', 0, 75]], $ = (n) => `$${n}.00`, euro = (n) => `${n},00 €`
  const forms = [
    (old, now) => [`${old ? `~~${$(old)}~~ ` : ''}${$(now)}`], (old, now) => [`${old ? $(old) + ' ' : ''}${$(now)}`], (old, now) => [`${$(now)}${old ? ' ' + $(old) : ''}`], (old, now) => [...(old ? [$(old)] : []), $(now)], (old, now) => [$(now), ...(old ? [$(old)] : [])],
    // Both ways to write it stand in the page, and only one of them is seen.
    (old, now) => [`Regular price${$(now)}`, `Regular price${old ? `~~${$(old)}~~` : ''}Sale price${$(now)}`, 'Unit priceper'],
    (old, now) => [old ? `Original price was: ${$(old)}.Current price is: ${$(now)}.` : $(now)], (old, now) => (old ? [`Regular price ${$(old)}`, `Sale price ${$(now)}`] : [`Regular price ${$(now)}`]), (old, now) => [...(old ? [`Was ${$(old)}`] : []), `Now ${$(now)}`],
    (old, now) => (old ? [`Ursprünglicher Preis war: ${euro(old)}`, `Aktueller Preis ist: ${euro(now)}.`] : [euro(now)]), (old, now) => [$(now), `4 payments of $${(now / 4).toFixed(2)}`], (old, now) => [$(now), `$${(now / 40).toFixed(2)} per oz`],
    // What is saved, the share and "Sale" may stand between the two.
    (old, now) => [...(old ? [`List price: ${$(old)}`, `Save ${$(old - now)}`] : []), $(now)], (old, now) => [$(now), ...(old ? [`${Math.round(100 - (100 * now) / old)}% off`, $(old)] : [])], (old, now) => [...(old ? [$(old), `-${Math.round(100 - (100 * now) / old)}%`] : []), $(now)], (old, now) => [...(old ? [$(old), 'Sale'] : []), $(now)],
    (old, now) => (old ? [$(old), `From ${$(now)}`] : [`From ${$(now)}`]), (old, now) => [`List price ${$(old || now + 5)}`, 'In stock', $(now)], (old, now) => [`RRP ${$(old || now + 5)} ${$(now)}`],
  ]
  const shelves = [...forms.flatMap((f) => [(n, ...x) => [`### ${n}`, ...f(...x)], (n, ...x) => [`-   [${n}](/p)`, ...f(...x).flatMap((l) => ['    ', '    ' + l])]]).map((card) => ['# Tents', ...goods.flatMap((g) => card(...g)), '', 'Help']), T('Tent | Price', ...goods.map(([n, old, now]) => `${n} | ${old ? $(old) + ' ' : ''}${$(now)}`))]
  for (const page of shelves) {
    const has = (row, n, now) => assert(row.includes(n) && new RegExp(`[: ]\\$?${now}[.,]00`).test(row) && !goods.some(([x]) => x !== n && row.includes(x)), `${page.slice(0, 8).join('\n')}\n${row}`)
    has(top(ranked(page, 'which tent is the cheapest?'), /^- price[^,]*, lowest/i), 'Fjord 2', 60)
    has(top(ranked(page, 'which tent is the most expensive?'), /^- price[^,]*, highest/i), 'Alta 2', 150)
    counts(page, `which tents cost under ${page.join('').includes('€') ? '€' : '$'}78?`, 3)
  }
  // A small sum beside a price is none, and what is saved, comes on top or is paid each month is no old price.
  const rows = (f) => ['# Tents', ...goods.map(([n, , now]) => `- ${n} ${f(now)}`)]
  for (const f of [(now) => `${$(now)} $5.00`, (now) => `${$(now)} (save $20.00)`, (now) => `${$(now)} $12.00/month`, (now) => `${$(now)} $12.50 shipping`, (now) => `${$(now)} $20.00 deposit`]) names(rows(f), 'which tent is the cheapest?', 'price, lowest', `- Fjord 2 ${f(60)}`)
})
test('Of a price for the whole and one for a part the whole one counts, unless the request names the part', () => {
  const bread = [['Rye bread', 3.2, 0.64, 4.1], ['Oat bread', 2.8, 0.7, 3.5], ['Spelt loaf', 4.5, 0.6, 5.9], ['Corn loaf', 3.9, 0.52, 4.4], ['Wheat rolls', 1.5, 0.75, 2.9], ['Barley bread', 5.2, 0.65, 6.1]], $ = (n) => `$${n.toFixed(2)}`, euro = (n) => `${n.toFixed(2).replace('.', ',')} €`
  const forms = [
    ['per 100 g', (n, all, bit) => [`### ${n}`, $(all), `${$(bit)} per 100 g`]], ['per 100 g', (n, all, bit) => [`### ${n}`, `${$(all)} (${$(bit)}/100g)`]], ['per ounce', (n, all, bit) => [`- ${n} ${$(all)}, ${$(bit)} / 100 g`]],
    ['per count', (n, all, bit) => [`### ${n}`, $(all), `(${$(bit)}/Count)`]], ['per slice', (n, all, bit) => [`### ${n}`, `${$(bit)} / slice`, $(all)]], ['per slice', (n, all, bit) => [`- ${n} ${$(bit)} per slice · ${$(all)}`]], ['each', (n, all, bit) => [n, $(all), `${$(bit)} each`, 'Add to cart']],
    ['per oz', (n, all, bit, old) => [`### ${n}`, $(old), $(all), 'Unit price', `${$(bit)} / per oz`]], ['per slice', (n, all, bit, old) => [`### ${n}`, `${$(old)} ${$(all)} (${$(bit)}/slice)`]],
    ['per kg', (n, all, bit) => [`### ${n}`, euro(all), '500 g', `1 kg = ${euro(bit)}`], euro], ['per kg', (n, all, bit) => [`### ${n}`, euro(all), `Grundpreis: ${euro(bit)} / 1 kg`], euro],
  ]
  for (const [part, form, money = $] of forms) {
    const page = ['# Bread', ...bread.flatMap((b) => form(...b)), 'Help'], is = (ask, key, n, much) => { const row = top(ranked(page, ask), key); assert(row.includes(n) && row.includes(`: ${money(much)}`.slice(row.startsWith('1.') ? 2 : 0)) && !bread.some(([x]) => x !== n && row.includes(x)), `${ask}\n${form(...bread[0]).join('\n')}\n${row}`) }
    is('which one is the cheapest?', /^- price[^,]*, lowest/, 'Wheat rolls', 1.5)
    is('which one is the most expensive?', /^- price[^,]*, highest/, 'Barley bread', 5.2)
    counts(page, `which ones cost under ${money === $ ? '$' : '€'}3?`, 2)
    counts(page, `which ones cost less than ${money(0.65).replace(',', '.')} ${part}?`, 3)
    if (part === 'each') continue
    is(`which one is the cheapest ${part}?`, /^- price[^,]*, lowest/, 'Corn loaf', 0.52)
    is(`which one is the most expensive ${part}?`, /^- price[^,]*, highest/, 'Wheat rolls', 0.75)
  }
  // Some of the goods have a price for the pound only.
  const fruit = [['Apples', '$1.99/lb'], ['Pineapple', '$3.50'], ['Bananas', '$0.59/lb'], ['Mango', '$1.25'], ['Kiwi', '$2.99'], ['Grapes', '$2.49/lb'], ['Melon', '$4.25']]
  for (const page of [['# Fruit', ...fruit.flatMap(([n, p]) => [`### ${n}`, p, 'Add to cart'])], ['# Fruit', ...fruit.map(([n, p]) => `- ${n} ${p}`)]]) { counts(page, 'which ones cost under $2?', 3); assert.match(top(ranked(page, 'which one is the cheapest?'), /^- price[^,]*, lowest/), /\$0\.59\/lb: (?:- )?Bananas/) }
  // Names over prices are no cards, and "Regular" can be one of these names.
  assert.match(within(['# Plans', 'Alta', 'Boden', 'Fjord', 'Inari', 'Kemi', ...[9, 19, 49, 29, 99].map((n) => `$${n}.00`)], 'which plans cost under $30?'), /3 of 5 rows have price under \$30: \$9\.00 /)
  assert.match(top(ranked(['# Tea', ...[['Small', 2.5], ['Regular', 3.5], ['Large', 4.5], ['Jug', 9]].flatMap(([n, p]) => [n, $(p)])], 'which tea is the most expensive?'), /^- price[^,]*, highest/), /\$9\.00: Jug/)
  counts(['# Lamps', ...[32, 28, 45, 39].flatMap((p, i) => [`### Lamp ${'ABCD'[i]}`, `$${p} / ${[12, 100, 7, 10][i]} reviews`])], 'which lamps have more than 9 reviews?', 3)
})
test('Other lines between the two prices of a card do not part them, and goods with one price each keep it', () => {
  const goods = [['Alta', 12.8, 0.64], ['Boden', 9.6, 0.8], ['Fjord', 7.4, 0.37], ['Inari', 14.2, 0.71], ['Kemi', 5.2, 0.65], ['Lofoten', 11.3, 0.45]], $ = (n) => `$${n.toFixed(2)}`, euro = (n) => `${n.toFixed(2).replace('.', ',')} €`
  const lines = [(i) => [`Pack of ${i + 2}`], () => ['In stock'], () => ['Free shipping'], () => ['inkl. MwSt. zzgl. Versandkosten'], (i) => [`${4 + i / 10} out of 5 stars`], (i) => [`by ${i % 2 ? 'Halden' : 'Nordmark'}`], (i) => [`${i + 1} bds 2 ba ${900 + i} sq ft - House for sale`], (i) => [`[${i + 20}] button "Add to cart"`, `Ready in ${i + 1} days`]]
  for (const between of lines) for (const name of [(n) => `### ${n}`, (n) => n]) for (const turned of [false, true]) for (const [each, count] of [[goods, 6], [goods.slice(0, 5).map((g, i) => (i === 1 ? [g[0], g[1]] : g)), 5]]) {
    const cards = each.map(([n, all, bit], i) => { const two = [[$(all)], between(i), bit ? [`${$(bit)} per 100 g`] : []]; return [name(n), ...(turned ? two.reverse() : two).flat()] }), page = ['# Goods', ...cards.flat(), 'Help']
    let at = 1
    for (const known of [undefined, [cards.map((c) => [at, (at += c.length) - 1])]]) {
      const text = `${known ? 'known' : 'unknown'}\n${cards.slice(0, 2).flat().join('\n')}`, low = (ask) => top(ranked(page, ask, [], known), /^- price[^,]*, lowest/)
      assert.match(low('which one is the cheapest?'), /\$5\.20: Kemi/, text); assert.match(within(page, 'which ones cost under $9?', [], known), new RegExp(`the number is 2\\. Of ${count} rows`), text)
      if (count === 6) assert.match(low('which one is the cheapest per 100 g?'), /\$0\.37 per 100 g: Fjord/, text)
    }
  }
  // What is said behind a price is no fee. Of a price without the tax and one with it, people pay the second one.
  for (const f of [(p) => [`${euro(p)} inkl. MwSt.`], (p) => [`ab ${euro(p)} zzgl. Versand`], (p) => [`${euro(p)} inkl. MwSt.`, `Grundpreis: ${euro(p / 2)} / 1 kg`], (p) => [`${euro(p)}`, `${euro(p / 2)}/kg inkl. MwSt. zzgl. Versand`]]) assert.match(top(ranked(['# Tee', ...goods.flatMap(([n, p]) => [`### ${n}`, ...f(p)])], 'which one is the cheapest?'), /^- price[^,]*, lowest/), /: 5,20 €: Kemi/, f(9)[0])
  for (const f of [(p) => [`${$(p)} + shipping`], (p) => [`${$(p)} + $4.99 shipping`], (p) => [`${$(p)} (tax included)`], (p) => [`${$(p)} with free delivery`], (p) => [`${$(p)} per item`], (p) => [`${$(p / 1.2)} ex VAT`, `${$(p)} inc VAT`], (p) => [`${$(p)} incl. VAT`, `${$(p / 1.2)} excl. VAT`], (p) => [$(p), '+ $4.99 shipping incl. VAT']]) {
    const page = ['# Tea', ...goods.flatMap(([n, p]) => [`### ${n}`, ...f(p)])]; assert.match(top(ranked(page, 'which one is the cheapest?'), /^- price[^,]*, lowest/), /\$5\.20(?: per item)?: Kemi/, f(9)[0]); counts(page, 'which ones cost under $9?', 2)
  }
  // Every second one of these is sold by weight, and none of them has two prices.
  for (const name of [(n) => `### ${n}`, (n) => n]) counts(['# Market', ...[['Apples', 1.99, 1], ['Mango', 1.25], ['Bananas', 0.59, 1], ['Kiwi', 2.99], ['Grapes', 2.49, 1], ['Melon', 4.25], ['Plums', 1.89, 1], ['Lemon', 0.75]].flatMap(([n, p, by]) => [name(n), $(p) + (by ? '/lb' : ''), by ? 'Add 1 lb to cart' : 'Add to cart'])], 'which ones cost under $2?', 5)
})
test('Packs of two, cloth by the yard, and prices below one', () => {
  const $ = (n) => `$${n.toFixed(2)}`, page = (f, rows) => ['# Goods', ...rows.flatMap((r, i) => f(['Alta', 'Boden', 'Fjord', 'Inari', 'Kemi', 'Lofoten'][i], ...r)), 'Help'], low = (p, ask, row) => assert.match(top(ranked(p, ask), /^- price[^,]*, lowest/), row, `${ask}\n${p.slice(0, 5).join('\n')}`)
  // The price of one is half of the whole, a little more or less when it is rounded.
  const packs = [[10.99, 5.5], [7.49, 3.75], [8.25, 4.13], [12.01, 6.01], [6.99, 3.5], [9.99, 5]]
  for (const f of [(n, all, one) => [`### ${n}`, $(all), `(${$(one)}/Count)`], (n, all, one) => [`### ${n}`, `${$(all)} ${$(one)} each`]]) { counts(page(f, packs), 'which ones cost under $8?', 2); low(page(f, packs), 'which one is the cheapest?', /\$6\.99: Kemi/) }
  for (const per of ['/yd', ' per foot', '/sq ft', '/m', ' / m²']) low(page((n, all, one) => [`### ${n}`, $(all), $(one) + per], [[9, 6], [14, 4], [7, 5.6], [20, 8], [6, 4.8]]), 'which one is the cheapest?', /\$6\.00: Kemi/)
  const juice = page((n, all, cents) => [`### ${n}`, `current price ${$(all)}`, `${cents} ¢/fl oz`], [[3.94, 24.6], [2.98, 31.2], [5.12, 16], [1.98, 33], [6.5, 12.7]])
  low(juice, 'which one is the cheapest?', /\$1\.98: Inari/); low(juice, 'on https://shop.example/juice, which one is the cheapest per fl oz?', /\$0\.127\/fl oz: Kemi/)
  // Nobody has divided these prices by the sizes.
  silent(page((n, gb, all) => [`### ${n}`, `${gb} GB`, $(all)], [[256, 99], [512, 149], [128, 79], [1000, 199], [500, 129]]), 'which drive is the cheapest per GB?')
  const coins = (f, ...list) => T('Coin | Price', ...list.map((x, i) => `${['Alta', 'Boden', 'Fjord', 'Inari', 'Kemi'][i]} | ${f(x)}`))
  sorts(coins((x) => '$' + x, '0.246', '1.05', '3.459', '0.0345', '12.5'), 'which coin is the cheapest?', 'Inari', 'Alta', 'Boden', 'Fjord'); sorts(coins((x) => x + ' €', '0,246', '1,05', '12,5', '0,0345'), 'which coin is the cheapest?', 'Inari', 'Alta', 'Boden', 'Fjord')
  // "$3.5" tells that the dot of "$3.459" is no thousand.
  low(page((n, p) => [`### ${n}`, `$${p}/gal`], [['3.459'], ['3.5'], ['3.299'], ['3.619'], ['3.389']]), 'which one is the cheapest?', /\$3\.299\/gal: Fjord/)
  const sweets = page((n, p) => [`- ${n} ${p}`], [['99¢'], ['$1.25'], ['50¢'], ['$3.10'], ['75¢']]); low(sweets, 'which one is the cheapest?', /\$0\.50: - Fjord/); counts(sweets, 'which ones cost under $1?', 3)
  // The size stands between the price of a flat and that of a square foot.
  for (const size of ['sq ft', 'sqft', 'm²']) {
    const flats = page((n, all, much, bit) => [`### ${n}`, `$${all},000`, `3 bds 2 ba ${much} ${size}`, `$${bit}/${size}`], [[450, 850, 529], [320, 700, 457], [610, 1400, 436], [275, 480, 573], [520, 1000, 520]])
    low(flats, 'which one is the cheapest?', /\$275,000: Inari/); low(flats, `which one is the cheapest per ${size === 'm²' ? 'square metre' : 'square foot'}?`, /\$436\/[^:]*: Fjord/); counts(flats, `which ones cost under $500 per ${size}?`, 2)
  }
  const shirts = page((n, all) => [`- ${n} / ${$(all)} / ${{ Boden: 'Red', Inari: 'Blue' }[n] || 'White'}`], [[20], [12], [25], [9], [31], [14]])
  sorts(shirts, 'which black/white shirt is the cheapest?', 'Inari', 'Boden', 'Lofoten', 'Alta')
  // What comes every month counts, and not what a part costs.
  low(page((n, a, b) => [`### ${n}`, `0,${a} €/kWh`, `${b},50 € / Monat`], [[2895, 12], [3120, 9], [2999, 11], [3350, 7], [2780, 14]]), 'which one is the cheapest?', /7,50 € \/ Monat: Inari/)
})
test('A table has a column for the price and one for the price of a part, and a request goes by one of them', () => {
  const loaves = [['Rye', 12.8, 0.64], ['Oat', 9.6, 0.8], ['Spelt', 7.4, 0.37], ['Corn', 14.2, 0.71], ['Wheat', 5.2, 0.65], ['Barley', 11.3, 0.45]], $ = (n) => `$${n.toFixed(2)}`
  const low = (page, ask, n, row) => assert.match(ranked(page, ask), new RegExp(`\\n(?:1\\.|- [^\\n]*, lowest:) ${plain(typeof n === 'string' ? n : $(n))}(?: [^:\\n]*)?: ${row} `), `${page[0]}: ${ask}\n${ranked(page, ask)}`)
  for (const [all, bit, part] of [['Price', 'Per 100 g', 'per 100 g'], ['Cost', 'Price per 100 g', 'per 100 g'], ['Pack price', '$/100 g', 'per 100 g'], ['Price ($)', 'Unit price', 'per 100 g'], ['Preis', 'Grundpreis', 'per kg'], ['Total', 'Per slice', 'per slice'], ['Our price', 'Cost per slice', 'per slice']]) for (const turned of [false, true]) {
    const page = T(`Bread | ${turned ? `${bit} | ${all}` : `${all} | ${bit}`}`, ...loaves.map(([n, a, b]) => `${n} | ${turned ? `${$(b)} | ${$(a)}` : `${$(a)} | ${$(b)}`}`))
    low(page, 'which bread is the cheapest?', 5.2, 'Wheat'); low(page, `which bread is the cheapest ${part}?`, 0.37, 'Spelt'); low(page, 'which bread has the lowest unit price?', 0.37, 'Spelt')
    counts(page, 'which breads cost under $10?', 3); counts(page, `which breads cost under $0.65 ${part}?`, 3)
    // Both of them in one request.
    low(page, `which bread over $8 is the cheapest ${part}?`, 0.45, 'Barley'); counts(page, `which breads cost under $12 and less than $0.65 ${part}?`, 2)
  }
  // In an order, the price of one and that of all of them are both prices.
  const order = T('Item | Qty | Unit price | Total', 'Pens | 10 | $1.20 | $12.00', 'Lamps | 1 | $9.50 | $9.50', 'Mugs | 4 | $6.00 | $24.00', 'Pads | 2 | $3.10 | $6.20')
  for (const k of ['Unit price', 'Total']) assert(ranked(order, 'which item is the most expensive?').includes(k), k)
  const inns = T('Inn | Per night | Total', ...[['Fjord', 129, 387], ['Oslo', 249, 498], ['Alta', 99, 396], ['Narvik', 189, 189], ['Bodo', 79, 553]].map(([n, a, b]) => `${n} | $${a} | $${b}`))
  low(inns, 'which inn is the cheapest per night?', '$79', 'Bodo'); low(inns, 'which inn is the cheapest in total?', '$189', 'Narvik'); counts(inns, 'which inns cost under $130 a night?', 3)
})
test('"The cheapest per ounce under $20" goes by two prices of a card', () => {
  const beans = [['Yara roast', 18.4, 1.15], ['Orin roast', 24.9, 0.78], ['Pell blend', 15.2, 1.27], ['Suri blend', 19.6, 0.98], ['Vela dark', 11.5, 1.44], ['Moss light', 31.7, 0.99]], $ = (n) => `$${n.toFixed(2)}`
  for (const form of [(n, all, bit) => [`### ${n}`, $(all), `(${$(bit)}/Ounce)`], (n, all, bit) => [`### ${n}`, `${$(all)} (${$(bit)} per oz)`], (n, all, bit) => [`- ${n}, ${$(all)}, ${$(bit)} / oz`]]) {
    const page = ['# Coffee', ...beans.flatMap((b) => form(...b)), 'Help'], is = (ask, row) => { const t = ranked(page, ask); assert(t.split('\n').slice(0, 3).some((l) => row.test(l)), `${ask}\n${t}`) }
    is('which coffee is the cheapest per ounce under $20?', /^(?:1\. |- price per ounce, lowest: )\$0\.98[^:]*: (?:- )?Suri blend/); is('which coffee under $1.20 per ounce costs less than $19?', /^$/)
    counts(page, 'which ones cost under $20 and under $1.20 per ounce?', 2); counts(page, 'which ones have a price per ounce under $1?', 3)
    is('which one costs the least per oz?', /^(?:1\. |- price[^,]*, lowest: )\$0\.78[^:]*: (?:- )?Orin roast/); is('which one is the cheapest?', /^(?:1\. |- price[^,]*, lowest: )\$11\.50: (?:- )?Vela dark/)
  }
  // Without such a price on the page, nothing is said.
  silent(['# Coffee', ...beans.flatMap(([n, all]) => [`### ${n}`, '16 oz', $(all)])], 'which coffee under $20 is the cheapest per ounce?')
})
test('Where only some of the goods have a price per ounce, only these are compared by it', () => {
  const goods = [['Yara', 18.4, 1.15], ['Orin', 24.9], ['Pell', 15.2, 1.27], ['Suri', 9.6, 0.98], ['Vela', 11.5], ['Moss', 31.7, 0.79], ['Birch', 8.2], ['Slate', 13.3, 1.33]], $ = (n) => `$${n.toFixed(2)}`
  const forms = [(n, all, bit) => [...n, all, ...bit], (n, all, bit) => [...n, ...bit, all], (n, all, bit) => [...n, all, 'In stock', ...bit, 'Add to cart'], (n, all, bit) => [...n, 'by Halden', all, ...bit], (n, all, bit) => [...n, [all, ...bit].join(' ')], (n, all, bit) => [all, ...bit, ...n]]
  for (const name of [(n) => `### ${n}`, (n) => n, (n) => `[${n}](https://halden.example/${n.toLowerCase()})`]) for (const part of [(n) => `(${$(n)}/Ounce)`, (n) => `${$(n)} per oz`, (n) => `${$(n)} / oz`]) for (const form of forms) {
    const cards = goods.map(([n, all, bit]) => form([name(n)], $(all), bit ? [part(bit)] : [])), page = ['# Coffee', ...cards.flat(), 'Help']
    let at = 1
    for (const known of [undefined, [cards.map((c) => [at, (at += c.length) - 1])]]) {
      // With the price above the name, "$1.15 per oz" may be the end of the card before. Then nothing is said rather than something wrong.
      const loose = !known && form === forms.at(-1), say = `${known ? 'known' : 'unknown'}\n${cards.slice(0, 2).flat().join('\n')}`
      const is = (ask, n) => { const t = ranked(page, ask, [], known), row = top(t, /^- price[^,]*, lowest/); if (!loose || t) assert(row.includes(n) && !goods.some(([x]) => x !== n && row.includes(x)), `${say}\n${ask}\n${t}`) }
      const has = (ask, ...of) => { const t = within(page, ask, [], known); if (!loose || t) { assert(t.includes(`the number is ${of.length}.`), `${say}\n${ask}\n${t}`); assert.deepEqual(goods.map(([n]) => n).filter((n) => t.includes(n)), of, `${say}\n${ask}\n${t}`) } }
      is('which one is the cheapest per ounce?', 'Moss'); is('which one is the cheapest?', 'Birch'); is('which one under $20 is the cheapest per ounce?', 'Suri')
      has('which ones cost under $1 per ounce?', 'Suri', 'Moss'); has('which ones cost under $20 and under $1 per ounce?', 'Suri'); has('which ones cost under $14?', 'Suri', 'Vela', 'Birch', 'Slate')
    }
  }
  // What comes on top of a price is none of its own.
  const page = ['# Coffee', ...goods.filter((g) => g[2]).flatMap(([n, all, bit]) => [$(all), `### ${n}`, '+ $4.99 shipping', `${$(bit)} per oz`]), 'Help']
  assert.match(top(ranked(page, 'which one is the cheapest per ounce?'), /^- price[^,]*, lowest/), /\$0\.79 per oz: Moss/); counts(page, 'which ones cost under $1 per ounce?', 2)
  // One such price is no comparison, and beside "$95 per night" the "$79" of another inn may be for a night as well.
  const plainly = (is) => ['# Coffee', ...goods.flatMap(([n, all], i) => [`### ${n}`, is(all, i)]), 'Shipping costs $2.00 per pound.']
  silent(plainly((p, i) => `${$(p)}${i === 3 ? ', $0.98 per oz' : ''}`), 'which one is the cheapest per ounce?', 'which one is the cheapest per pound?'); silent(plainly((p, i) => `$${Math.round(p * 10)}${i % 2 ? '' : ' per night'}`), 'which one is the cheapest per night?', 'which ones cost under $130 per night?')
  // Without a whole price "under $15" would be one for the ounce as well.
  assert.equal(within(['# Coffee', ...goods.filter((g) => g[2]).flatMap(([n, , bit]) => [`### ${n}`, `${$(bit)} per oz`])], 'which ones cost under $15 and under $1 per ounce?'), '')
  // Petrol has three digits behind the point, and no thousands.
  for (const [cap, f] of [['$3.45', (n) => `$3.${n}`], ['€3.45', (n) => `3,${n} €`]]) counts(['# Petrol', ...[459, 299, 619, 389, 549].flatMap((n, i) => [`### ${goods[i][0]}`, f(n)])], `which ones cost under ${cap}?`, 2)
})
test('However often a card says its prices, and whatever it cost before, it has one price and one for the ounce', () => {
  const goods = [['Yara', 18.4, 1.15], ['Orin', 24.9, 0.72], ['Pell', 15.2, 1.27], ['Suri', 9.6, 0.98], ['Vela', 11.5, 1.44], ['Moss', 31.7, 0.79], ['Birch', 8.2, 1.37], ['Slate', 13.3, 1.33]], $ = (n) => `$${n.toFixed(2)}`
  // For screen readers a price stands there once more, its cents apart.
  const whole = [(a) => [$(a) + $(a)], (a) => [`${$(a)} ${a.toFixed(2).replace('.', ' ')}`], (a) => [`${$(a)} $ ${a.toFixed(2).replace('.', ' . ')}`], (a) => [`Was ${$(a + 3)} Now ${$(a)}`], (a) => [`Was ${$(a + 3)}`, $(a)], (a) => [$(a), `Typical: ${$(a + 3)}${$(a + 3)}`], (a) => [$(a), `M.R.P.: ${$(a + 3)}`], (a) => [$(a + 3), $(a)]]
  const part = [(b) => [`${$(b)} per oz`], (b) => [`(${$(b)}${$(b)}/Ounce)`], (b) => [`was ${$(b + 0.2)}/oz now ${$(b)}/oz`], (b) => [`~~${$(b + 0.2)}/oz~~ ${$(b)}/oz`]]
  // And all of them can stand there twice, for small screens and for large ones, or once more below the button.
  const order = [(n, a, b) => [n, ...a, ...b], (n, a, b) => [n, ...b, ...a], (n, a, b) => [...a, ...b, n], (n, a, b) => [...a, n, ...b], (n, a, b) => [n, ...a, 'In stock', ...b], (n, a, b) => [n, ...a, ...b, ...a, ...b], (n, a, b) => [n, ...a, ...b, 'Add to basket', ...a, ...b], (n, a, b) => [...a, ...b, n, 'Add to basket', ...a, ...b], (n, a, b) => [n, ...a, ...b, 'Add to basket', ...b]]
  for (const [w, p] of [...whole.map((w, i) => [w, part[i % 4]]), ...part.slice(1).map((p) => [(a) => [$(a)], p])]) order.forEach((put, k) => {
    const cards = goods.map(([n, a, b]) => put(k % 2 ? n : `### ${n}`, w(a), p(b))), page = ['# Coffee', ...cards.flat(), 'Help']
    let at = 1
    for (const known of [undefined, [cards.map((c) => [at, (at += c.length) - 1])]]) {
      const say = `${known ? 'known' : 'unknown'}\n${cards.slice(0, 2).flat().join('\n')}`, has = (row, n) => assert(row.includes(n) && !goods.some(([x]) => x !== n && row.includes(x)), `${say}\n${row}`)
      for (const [ask, n] of [['which one is the cheapest?', 'Birch'], ['which one is the cheapest per ounce?', 'Orin']]) has(top(ranked(page, ask, [], known), /^- price[^,]*, lowest/), n)
      assert.match(within(page, 'which ones cost under $16 and under $1.30 per ounce?', [], known), /^Counted by the app: the number is 2\. /, say)
    }
  })
  // Two rooms of a hotel can cost the same.
  const inns = ['# Inns', ...[['Harbor Inn', 120, 120, 180], ['Quay Lodge', 95, 140, 140], ['Mill House', 210, 110, 110]].flatMap(([n, ...p]) => [`## ${n}`, ...p.flatMap((x, i) => [['Small room', 'Large room', 'Suite'][i], `$${x}`])])]
  const hotels = [0, 1, 2].map((i) => [1 + i * 7, 7 + i * 7]), rooms = hotels.flatMap(([from]) => [0, 1, 2].map((i) => [from + 1 + i * 2, from + 2 + i * 2]))
  assert.match(within(inns, 'which rooms cost under $130?', [], [hotels, rooms]), /^Counted by the app: (?:the number is )?5/)
})
test('A card can begin with its price, and some of them lack the one for the ounce', () => {
  const goods = [['Yara', 18.4, 1.15], ['Orin', 24.9, 0.72], ['Pell', 15.2, 1.27], ['Suri', 9.6, 0.98], ['Vela', 11.5, 1.44], ['Moss', 31.7, 0.79], ['Birch', 8.2, 1.37], ['Slate', 13.3, 1.33]], $ = (n) => `$${n.toFixed(2)}`
  let k = 0
  // "$18.40", "Yara", "$1.15 per oz" and "Yara", "$1.15 per oz", "$18.40": the name above the first price tells them apart.
  const order = [(x, a, b) => [...a, x, ...b], (x, a, b) => [...a, x, 'In stock', 'Add to cart', ...b], (x, a, b) => [x, ...b, ...a]]
  for (const name of [(x) => `### ${x}`, (x) => x, (x) => `[${x}](/goods/${x.toLowerCase()})`, (x) => `**${x}**`]) for (const put of order) for (const old of [(a) => [$(a)], (a) => [`Was ${$(a + 3)}`, $(a)], (a) => [$(a), `~~${$(a + 3)}~~`]]) for (const lack of [[], [1], [7], [0, 7], [2, 4]]) {
    const page = ['# Coffee', ...goods.flatMap(([x, a, b], i) => put(name(x), old(a), lack.includes(i) ? [] : [`${$(b)} per oz`])), ...(k++ % 2 ? ['Gift cards', 'from $10.00'] : []), 'Help']
    for (const [ask, is] of [['which one is the cheapest?', 'Birch'], ['which one is the cheapest per ounce?', lack.includes(1) ? 'Moss' : 'Orin'], ['which ones cost under $16 and under $1.30 per ounce?', lack.includes(2) ? 'Suri' : 'Pell,Suri']]) {
      const t = is.includes(',') || is === 'Suri' ? within(page, ask) : ranked(page, ask), row = /^Counted/.test(t) ? t : top(t, /^- price[^,]*, lowest/)
      assert.equal(goods.map(([x]) => x).filter((x) => row.includes(x)).join(), is, `${page.slice(0, 9).join('\n')}\n${ask}\n${t}`)
    }
  }
})
test('What subscribers and members pay, and what used ones cost, is not the price of a card', () => {
  const goods = [['Yara ground coffee', 18.4, 1.15, 16], ['Orin dark roast', 24.9, 0.72, 35], ['Pell house blend', 15.2, 1.27, 12], ['Suri morning cup', 9.6, 0.98, 10], ['Vela espresso beans', 11.5, 1.44, 8], ['Moss decaf', 31.7, 0.79, 40], ['Birch light roast', 8.2, 1.37, 6], ['Slate breakfast blend', 13.3, 1.33, 10], ['Fjord whole bean', 27.3, 1.14, 24]], $ = (n) => `$${n.toFixed(2)}`
  const card = ([n, a, b, oz], i, name) => [
    ...(i % 3 ? [] : ['Sponsored']), name(`${n}, ${oz} oz`), `${(4 + i / 10).toFixed(1)} out of 5 stars`, `(${1204 + i * 311})`, ...(i % 2 ? ['300+ bought in past month'] : []), `${$(a)}${$(a)} (${$(b)}${$(b)}/Ounce)`, ...(i % 2 ? [] : [`List: ${$(a + 5)}${$(a + 5)}`]),
    ...(i % 3 === 1 ? [`${$(a * 0.95)} with Subscribe & Save discount`] : []), ...(i % 4 ? [] : ['Save $2.00 with coupon']), ...(i % 3 ? [] : [`or 4 payments of ${$(a / 4)}`]), ...(i % 2 ? ['FREE delivery Tue, Jan 6 on $35 of items shipped by Halden', 'Or fastest delivery Tomorrow, Jan 2'] : []),
    ...(i % 5 ? [] : ['Only 3 left in stock - order soon.']), ...(i % 3 === 2 ? ['More Buying Choices', `${$(a * 0.7)}${$(a * 0.7)} (13 used & new offers)`] : []), 'Add to cart',
  ]
  const both = (cards, use) => { let at = 1; const page = ['# Results', ...cards.flat(), 'Help']; for (const known of [undefined, [cards.map((c) => [at, (at += c.length) - 1])]]) use(page, known) }, low = (page, ask, known, row) => assert.match(top(ranked(page, ask, [], known), /^- price[^,]*, lowest/), row, `${known ? 'known' : 'unknown'}\n${page.slice(0, 20).join('\n')}`)
  const number = (page, ask, known, n) => assert.match(within(page, ask, [], known), new RegExp(`^Counted by the app: the number is ${n}\\. `), `${ask} ${known ? 'known' : 'unknown'}\n${page.slice(0, 20).join('\n')}`)
  for (const name of [(n) => `## ${n}`, (n) => n]) {
    both(goods.map((g, i) => card(g, i, name)), (page, known) => { low(page, 'which one is the cheapest?', known, /\$8\.20: Birch/); low(page, 'which one is the cheapest per ounce?', known, /\$0\.72\/Ounce: Orin/); number(page, 'which ones cost under $16?', known, 5) })
    both(goods.map((g, i) => (i === 3 ? [name(g[0]), '4.3 out of 5 stars', 'Currently unavailable.'] : card(g, i, name))), (page, known) => { low(page, 'which one is the cheapest?', known, /\$8\.20: Birch/); number(page, 'which ones cost under $16?', known, 4) })
    // Where a card has nothing but such an offer, that is its price. Without a heading above it, nothing tells that it is a card of its own, and the app asks its browser.
    both(goods.map((g, i) => (i === 3 ? [name(g[0]), '4.3 out of 5 stars', 'No featured offers available', '$7.10 (4 used & new offers)'] : card(g, i, name))), (page, known) => {
      if (known || name('').startsWith('#')) low(page, 'which one is the cheapest?', known, /\$7\.10: Suri/); else assert.match(ranked(page, 'which one is the cheapest?'), /^Checked by the app: these rows do not tell which name belongs/)
    })
  }
  // Nor is it where all of them have only such a price, or where the request asks for it.
  for (const words of ['Used from ', 'Members pay ']) both(goods.map(([n, a]) => [`### ${n}`, words + $(a)]), (page, known) => { low(page, 'which one is the cheapest?', known, /\$8\.20: Birch/); number(page, 'which ones cost under $16?', known, 5) })
  both(goods.map(([n, a], i) => [`### ${n}`, $(a), `${$(a * (i === 7 ? 0.5 : 0.95))} with a subscription`]), (page, known) => {
    low(page, 'which one is the cheapest?', known, /\$8\.20: Birch/); number(page, 'which ones cost under $9?', known, 1)
    if (known) { low(page, 'which one is the cheapest with a subscription?', known, /\$6\.65: Slate/); number(page, 'which ones cost under $9 with a subscription?', known, 2) }
  })
})
// Eight goods with their price and the one for the ounce. Each page is asked for the cheapest one, the dearest one, the cheapest one per ounce and those under $16. gone: which of them are sold out. may: whether the app can say that the page does not tell it. goods: the same ones with other names. How many times it did so is returned.
const coffee = [['Yara', 18.4, 1.15], ['Orin', 24.9, 0.72], ['Pell', 15.2, 1.27], ['Suri', 9.6, 0.98], ['Vela', 11.5, 1.44], ['Moss', 31.7, 0.79], ['Birch', 8.2, 1.37], ['Slate', 13.3, 1.33]], usd = (n) => `$${n.toFixed(2)}`
const asks = (page, known, { gone = [], part = true, may = false, goods = coffee } = {}) => {
  let told = 0
  const left = goods.filter((_g, i) => !gone.includes(i)), named = (s) => goods.filter(([n]) => new RegExp(`(?<![\\p{L}\\d])${plain(n)}(?![\\p{L}\\d])`, 'u').test(s)).map(([n]) => n).join(), least = (l, f) => l.reduce((a, b) => (f(b) < f(a) ? b : a))[0]
  const is = (ask, text, row, want) => { if (may && /do not tell which name/.test(text)) told++; else assert.equal(named(row), want, `${ask} ${known ? 'known' : 'unknown'}\n${page.slice(0, 24).join('\n')}\n${text}`) }
  for (const [ask, want, key] of [['which one is the cheapest?', least(left, (g) => g[1]), /^- price[^,]*, lowest/], ['which one is the most expensive?', least(left, (g) => -g[1]), /^- price[^,]*, highest/], ...(part ? [['which one is the cheapest per ounce?', least(left, (g) => g[2]), /^- price[^,]*, lowest/]] : [])]) { const t = ranked(page, ask, [], known); is(ask, t, top(t, key), want) }
  const t = within(page, 'which ones cost under $16?', [], known); is('which ones cost under $16?', t, t, left.filter((g) => g[1] < 16).map(([n]) => n).join())
  return told
}
// The page with these cards, and the lists that the app's browser tells with it. inner: the boxes of a card, from which to which of its lines each one goes.
const grid = (cards, inner = () => []) => { let at = 2; const own = cards.map((c) => [at, (at += c.length) - 1]), boxes = cards.map((c, i) => inner(c, i).map((b) => b && b.map((x) => own[i][0] + x))); return [['# Coffee', '8 products', ...cards.flat(), 'Help'], [own, ...boxes[0].map((_b, j) => boxes.map((b) => b[j]).filter(Boolean)).filter((l) => l.length > 2)]] }
test('All prices of a card can stand on one line, and a card can have boxes for its prices, its sizes and its facts', () => {
  const lines = [
    ['$A $O (crossed out) 14% off $B/oz'], ['$O (crossed out) $A $B/oz'], ['List price: $O (crossed out)', '$A incl. VAT', 'Unit price', '$B/oz'], ['$A Free shipping Save $3.00 $B/oz'], ['-14% $A $O (crossed out)', '1 oz = $B'], ['Was $O Now $A', '($B / Ounce)'], ['$A incl. VAT', '$B/oz', '$M with a subscription'],
    ['$A $O (crossed out)', '$B/oz', '[12] button "Add to cart, $A $O"'], ['New', '$A', '$B/oz', 'New Add to basket'], ['$O (crossed out) $A', '$B/oz', '8 oz', '16 oz', '32 oz', '$O (crossed out) $A', '$B/oz'], ['$A', '$B/oz', '$M (4 used & new offers)'], ['Current price: $A', 'Typical: $O (crossed out)', '$B per oz'],
  ]
  const say = (l, a, b) => l.replaceAll('$O', () => usd(a + 3)).replaceAll('$M', () => usd(a * 0.7)).replaceAll('$A', () => usd(a)).replaceAll('$B', () => usd(b))
  for (const [f, form] of lines.entries()) for (const [m, name] of [(n) => `### ${n}`, (n) => `${n}[12]`, (n) => n].entries()) for (const last of [false, true]) for (const [g, gone] of [[], [1], [0, 5, 6]].entries()) {
    // A third of all these pages, so that any two of these things still meet.
    if ((f + m + last + g) % 3) continue
    const cards = coffee.map(([n, a, b], i) => { const own = gone.includes(i) ? ['Sold out'] : form.map((l) => say(l, a, b)); return last ? [...own, name(n)] : [name(n), ...own] })
    asks(...grid(cards), { gone })
    // The old price, the block of prices and the button have boxes of their own, and so have three facts on each card.
    const facts = cards.map((c, i) => [...c, `${i + 2} cups`, `${i + 20} g per cup`, 'Whole beans'])
    asks(...grid(facts, (c, i) => [!gone.includes(i) && [1, 1], !gone.includes(i) && [last ? 0 : 1, c.length - (last ? 5 : 4)], ...[3, 2, 1].map((k) => [c.length - k, c.length - k])]), { gone })
  }
})
test('On a fetched page the prices can be bold, glued together or stand around the name, and some goods are sold out', () => {
  const forms = [
    [['**$A** ~~$O~~'], ['$B/oz']], [['Was$OSale$A$B/oz']], [['Current price:$A ~~$O~~(14% off)$B per oz']], [['$A incl. VAT~~$O~~(14% off)'], ['Unit price'], ['$B/oz']], [['\\-14%$A ($B / Ounce)']], [['$A Free shipping Save $3.00 $B/oz']], [['~~$O~~ $**A** $B/oz']],
  ]
  const say = (l, a, b) => l.replaceAll('$O', () => usd(a + 3)).replaceAll('$**A**', () => `$**${Math.floor(a)}**.${a.toFixed(2).split('.')[1]}`).replaceAll('$A', () => usd(a)).replaceAll('$B', () => usd(b)), wide = (l) => l.flatMap((x) => [x, ''])
  const sizes = ['-   8 oz', '-   16 oz', '-   32 oz', '']
  const order = [(n, p) => [...wide([n]), ...p], (n, p) => [...wide([n]), ...p, ...p], (n, p) => [...p, ...wide([n]), ...p], (n, p) => [...wide([n]), ...p, ...sizes, ...p], (n, p) => [...p, ...wide([n]), ...sizes, ...p], (n, p) => [...wide([n]), ...p, ...wide(['Add to cart']), ...p], (n, p) => [...wide(['[![' + n.replace(/\W*(\p{L}+).*/u, '$1') + '](/p.jpg)']), ...p, ...wide([n]), ...wide(['](/x/' + n.length + ')'])]]
  let k = 0
  for (const [f, form] of forms.entries()) for (const [m, name] of [(n) => `### [${n}](/goods/${n.toLowerCase()})`, (n) => `## ${n}`, (n) => n, (n) => `**${n}**`].entries()) for (const [o, put] of order.entries()) {
    // A third of all these pages, so that any two of these things still meet.
    if ((f + m + o) % 3) continue
    // One of the goods is sold out, or the first two, or three of them in a row, or the last one. Then a line with a price below all of them is none of it.
    for (const gone of [[], [[1], [0, 1], [2, 3, 4], [7]][k % 4]]) {
      const cards = coffee.map(([n, a, b], i) => put(name(n), wide(gone.includes(i) ? ['Sold out'] : form.flat().map((l) => say(l, a, b))))), foot = k++ % 2 ? ['Gift cards from $5.00', '', 'Help'] : ['## Customer reviews', '', 'Great shop, paid $40.00 for three.', '', 'Help']
      asks(['# Coffee', '', ...cards.flat(), ...foot], undefined, { gone, may: true })
    }
  }
  // The stars of bold words help to tell the cards apart. The rows are shown without them, and "**All**" is still no region.
  const shops = ranked(['| Region | Shops | Release |', '| --- | --- | --- |', ...[['Nord 1', 41, 1840], ['Ost 2', 18, 7], ['Mitte 3', 27, 90], ['West 4', 33, 12], ['All', 119, 1]].map(([a, b, c]) => `| **${a}** | ${b} | **next-${c}** |`)], 'which region has the most shops?')
  assert.match(shops, /^Compared by the app over 4 rows without "All"[^]*\n- Shops, highest: 41: Nord 1 \| 41 \| next-1840$/); assert.doesNotMatch(shops, /\*\*|Release/)
  for (const card of [([n, a]) => [`-   **${n} 5** ${usd(a)}`], ([n, a]) => [`**${n} 5** 4.2 out of 5 stars`, '', `**${usd(a)}** ~~${usd(a + 3)}~~`, '']]) { const t = ranked(['# Coffee', '', ...coffee.flatMap(card), '', 'Help'], 'which one is the cheapest?'); assert.match(t, /\n- price, lowest: \$8\.20: (?:- )?Birch 5 /); assert.doesNotMatch(t, /\*\*/) }
})
test('Each price of a fetched page goes to its own name, also where some of the goods have no price for a part or are sold out', () => {
  const at = (n) => `/x/${n.toLowerCase().replace(/\W+/g, '-')}`, pic = (n) => `![${n}](/p.gif)`, wide = (l) => l.flatMap((x) => [x, '']), moved = ([first, ...rest]) => [`-   ${first}`, ...rest.flatMap((x) => ['    ', `    ${x}`])]
  // n: the name, p: its price, o: the one before, u: the one for an ounce where it has one. The second function says how a good that is sold out looks.
  const forms = [
    [(n, p, o, u) => wide(u ? [`**${n}** ${u}/oz`, p] : [`**${n}**`, p]), (n) => wide([`**${n}**`, '**Sold out**'])],
    [(n, p, o, u) => wide(u ? [`**[${n}](${at(n)})** ${p}`, `${u} per oz`] : [`**[${n}](${at(n)})** ${p}`]), (n) => wide([`**[${n}](${at(n)})** Sold out`])],
    [(n, p, o, u) => (u ? [`[${pic(n)}**${n}**`, '', `_${u} per oz_`, '', `~~${o}~~ ${p}`, '', `](${at(n)})`, ''] : wide([`[${pic(n)}**${n}** ~~${o}~~ ${p}](${at(n)})`])), (n) => wide([`[${pic(n)}**${n}** Sold out](${at(n)})`])],
    [(n, p, o, u) => wide([`[${pic(n)}${n}`, ...(u ? [`${u}/oz`] : []), `Was ${o} Now ${p}`, `](${at(n)})`]), (n) => wide([`[${pic(n)}${n} Sold out](${at(n)})`])],
    [(n, p, o, u) => wide([`[Now ${p} ${pic(n)}**${n}**`, ...(u ? [`${u}/oz`] : []), `](${at(n)})`]), (n) => wide([`[Sold out ${pic(n)}**${n}**](${at(n)})`])],
    [(n, p, o, u) => wide([`[View ${pic(n)} **${n}**`, `~~${o}~~ Now ${p}`, ...(u ? [`${u} per oz`] : []), `](${at(n)})`]), (n) => wide([`[View ${pic(n)} **${n}**`, 'Sold out', `](${at(n)})`])],
    [(n, p, o, u) => wide([`[${pic(n)}${n} 4.2 out of 5 stars`, ...(u ? [`${u} / oz`] : []), p, `](${at(n)})`]), (n) => wide([`[${pic(n)}${n} 4.2 out of 5 stars`, '_Sold out_', `](${at(n)})`])],
    [(n, p, o, u) => wide([`4.2 out of 5 stars${pic(n)}**${n}**`, `${p} ~~${o}~~`, ...(u ? [`${u}/oz`] : [])]), (n) => wide([`4.2 out of 5 stars${pic(n)}**${n}**`, '**Sold out**'])],
    [(n, p, o, u) => wide(u ? [`**${p} ~~${o}~~**`, `${u}/oz`, `**[${n}](${at(n)})** In stock`] : [`**${p} ~~${o}~~** **[${n}](${at(n)})** In stock`]), (n) => wide([`Sold out **[${n}](${at(n)})**`])],
    [(n, p, o, u) => moved(u ? [`**${p} ~~${o}~~**`, `${u}/oz`, `**[${n}](${at(n)})** In stock`] : [`**${p} ~~${o}~~** **[${n}](${at(n)})** In stock`]), (n) => moved(['**Sold out**', `**[${n}](${at(n)})**`])],
    [(n, p, o, u) => moved([` [${n}](${at(n)})`, `Free shipping ~~${o}~~ **${p}**`, ...(u ? [`(${u}/oz)`] : [])]), (n) => moved([` [${n}](${at(n)})`, 'Sold out'])],
    [(n, p, o, u) => [`**[${n}](${at(n)})**  `, ...(u ? [`${u}/oz  `] : []), `${p} ~~${o}~~`, ''], (n) => [`**[${n}](${at(n)})**  `, 'Sold out', '']],
    [(n, p, o, u) => wide([`**${n}**, 16 oz, was ${o}`, ...(u ? [`${u}/oz Now ${p}`] : [`Now ${p}`])]), (n) => wide([`**${n}**, 16 oz`, 'Sold out'])],
    [(n, p, o, u) => wide([`[${n}](${at(n)})`, 'Price', p, ...(u ? [`~~${o}~~`] : []), '16 oz', 'Price', p, ...(u ? [`~~${o}~~`] : [])]), (n) => wide([`[${n}](${at(n)})`, 'Sold out'])],
    [(n, p, o, u) => wide(['16 oz', `${pic(n)} [${n}](${at(n)}) Now ${p}`, ...(u ? [`${u} per oz`] : [])]), (n) => wide(['16 oz', `${pic(n)} [${n}](${at(n)}) Sold out`])],
    [(n, p, o, u) => wide(u ? [`[**${n}** 35 oz`, `(${u}/oz)`, `**Now ${p} ~~${o}~~**`, `](${at(n)}) Add to cart`] : [`[**${n}** 35 oz **Now ${p} ~~${o}~~**](${at(n)}) Add to cart`]), (n) => wide([`[**${n}** 16 oz **Sold out**](${at(n)}) Add to cart`])],
    [(n, p, o, u) => wide(u ? [`[Was ${o} **${p}**`, `${u} per oz`, `**${n}**`, `](${at(n)})`] : [`[Was ${o} **${p}** **${n}**](${at(n)})`]), (n) => wide([`[**Sold out** **${n}**](${at(n)})`])],
    [(n, p, o, u) => wide(u ? [`~~${o}~~ ${p}`, `${u} per oz [${n}](${at(n)}) 4.2 out of 5 stars`] : [`~~${o}~~ ${p} [${n}](${at(n)}) 4.2 out of 5 stars`]), (n) => wide([`Sold out [${n}](${at(n)}) 4.2 out of 5 stars`])],
    [(n, p, o, u) => [...wide([n, `${p} ~~${o}~~(14% off)${u ? ` ${u} per oz` : ''}`]), '-   8 oz', '-   16 oz', '-   32 oz', ''], (n) => [...wide([n, 'Sold out']), '-   8 oz', '-   16 oz', '-   32 oz', '']],
    [(n, p, o, u) => wide([`[${pic(n)}](${at(n)})`, n, '16 oz', u ? `${p} ${u}/oz` : p]), (n) => wide([`[${pic(n)}](${at(n)})`, n, '16 oz', 'Sold out'])],
  ]
  const feet = [['Help'], ['Gift cards from $5.00', '', 'Help'], ['## Customer reviews', '', 'Great shop, paid $40.00 for three.', '', 'Help']]
  let all = 0, told = 0
  // Every second good has a price for an ounce, or all but the first and the last one, or all of them.
  for (const [f, [good, none]] of forms.entries()) for (const [h, has] of [(i) => i % 2, (i) => i && i < 7, () => true].entries()) for (const [g, gone] of [[], [5], [1, 5], [0, 1, 2, 7]].entries()) for (const [b, foot] of feet.entries()) {
    // A third of all these pages, so that any two of these things still meet.
    if ((f + h + g + b) % 3) continue
    const cards = coffee.map(([n, a, b], i) => (gone.includes(i) ? none(n) : good(n, usd(a), usd(a + 3), has(i) && usd(b))))
    all += 3; told += asks(['# Coffee', '', 'Free shipping $35+', '', ...cards.flat(), ...foot], undefined, { gone, part: false, may: true })
  }
  assert(told < all / 10, `${told} of ${all} answers say that the page does not tell it`)
  // Names that differ only in a number, and some that have none. Names that hold a size, and some with several words.
  const others = [
    ['Room 1', 'Room 2', 'Room 3', 'Room 4', 'Room 5', 'Room 6', 'Suite', 'Loft'], ['Nova 5', 'Nova 6', 'Nova 7', 'Nova 8', 'Nova 9', 'Nova 10', 'Nova 11', 'Nova 12'], ['Nova 5 Pro', 'Nova 6 Pro', 'Nova 7 Max', 'Nova Fold', 'Nova 8 Pro', 'Nova 9 Lite', 'Nova Mini', 'Nova 10 Pro'],
    ['Arabica 250 g', 'Robusta 500 g', 'Dark Roast 12 oz', 'House Blend 1 kg', 'Espresso 340 g', 'Mild 2 lb', 'Decaf 16 oz', 'Mocha 750 g'], ['Camping Lantern, Green', 'Yara & Orin Set', 'Pell No. 9', 'Suri (2-pack)', 'Vela – Light', 'Moss/Grey', "Birch's Best", 'Slate Classic'],
  ]
  all = told = 0
  for (const [k, names] of others.entries()) for (const [f, [good, none]] of forms.entries()) for (const [gone, foot] of [[[], feet[1]], [[[5], [1, 5], [0, 1, 2], [7]][(k + f) % 4], feet[0]]]) {
    const goods = coffee.map(([, a, b], i) => [names[i], a, b]), cards = goods.map(([n, a, b], i) => (gone.includes(i) ? none(n) : good(n, usd(a), usd(a + 3), (k + f) % 2 ? i % 2 && usd(b) : usd(b))))
    all += 3; told += asks(['# Shop', '', ...cards.flat(), ...foot], undefined, { gone, part: false, may: true, goods })
  }
  assert(told < all / 10, `${told} of ${all} answers say that the page does not tell it`)
})
test('Goods that take one line each, goods with ten lines, and "Free shipping" in front of a price', () => {
  const link = (n) => `[${n}](/x/${n.toLowerCase()})`, rows = (f, gone = []) => ['# Coffee', '', ...coffee.flatMap(([n, a, b], i) => [f(n, usd(a), usd(b), gone.includes(i), i), '']), 'Gift cards from $5.00', '', 'Help']
  const lines = [
    (n, a, b, out) => `![${n}](/p.gif)**${link(n)}** ${out ? 'Sold out' : a}`, (n, a, b, out) => (out ? `Sold out **${link(n)}**` : `**${a}** **${link(n)}** View`), (n, a, b, out) => `[${n} ${out ? 'Sold out' : a}](/x/${n.toLowerCase()})`,
    (n, a, b, out, i) => `- ${n} 4.${i} out of 5 stars (1${i}0) ${out ? 'Sold out' : `${a} ${b}/oz`}[${i + 12}]`, (n, a, b, out) => `${link(n)} ${out ? 'Sold out' : `Free shipping ${a}`}`,
  ]
  for (const line of lines) for (const gone of [[], [2, 5], [0], [6, 7]]) asks(rows(line, gone), undefined, { gone, part: false })
  // Each of the goods has ten lines. Where many are sold out, two cards stand between two prices.
  const facts = ['250 g', 'Whole beans', 'Medium roast', 'From a small farm', 'Roasted each Monday', 'Notes of cocoa', 'Good for filters']
  for (const gone of [[], [1, 2, 4, 6]]) for (const head of [(n) => `### ${link(n)}`, (n) => `**${n}**`]) asks(['# Coffee', '', ...coffee.flatMap(([n, a], i) => [head(n), ...facts, gone.includes(i) ? 'Sold out' : usd(a), '[Add to cart](/cart)'].flatMap((x) => [x, ''])), 'Help'], undefined, { gone, part: false })
  // Every card says "from", the first one too.
  const shows = [['Harbor Run', 28], ['Quay Night', 35], ['Mill Fair', 19], ['Moss Walk', 42], ['Hill Concert', 64], ['Lake Swim', 23]], page = (f) => ['# Events', '', ...shows.flatMap(([n, a], i) => [`### ${n}`, '', `Sat ${i + 7} March`, '', f(a), '']), 'Help']
  for (const f of [(a) => `Tickets from ${usd(a)} incl. fees`, (a) => `From ${usd(a)}`, (a) => `from ${usd(a)} + fees`]) assert.match(top(ranked(page(f), 'which one is the cheapest?'), /^- price[^,]*, lowest/), /\$19\.00[^:]*: Mill Fair/, f(1))
})
test('Goods in a list of a fetched page, one below the other or each one on a line', () => {
  const forms = [
    ([n, a, b]) => [`-   ### [${n}](/goods/${n.toLowerCase()})`, '    ', `    ${usd(a)} ~~${usd(a + 3)}~~`, '    ', `    ${usd(b)} per oz`, '    ', '    Add to cart'], ([n, a, b]) => [`-   [${n}](/goods/${n.toLowerCase()}) New`, '    ', `    **${usd(a)}** ${usd(b)}/oz`, '    ', `    ${usd(a * 0.9)} with a subscription`, '    ', `    **${usd(a)}** ${usd(b)}/oz`],
    ([n, a, b]) => [`-   ${n} ${usd(a)} ~~${usd(a + 3)}~~ ${usd(b)}/oz`], ([n, a, b]) => [`[${n} Was ${usd(a + 3)} Now ${usd(a)} ${usd(b)} per oz](/x/${n.toLowerCase()})`, ''], ([n, a, b]) => [`[${n} ${usd(a)} incl. VAT ${usd(b)} / oz In stock](/x/${n.toLowerCase()})`, ''],
  ]
  for (const form of forms) for (const foot of [['Help'], ['', 'Gift cards from $5.00', '', 'Help']]) asks(['# Coffee', '', ...coffee.flatMap(form), ...foot])
  // Dr., feat. and "approx." end no sentence.
  for (const name of [(n) => `Dr. ${n} feat. Halden`, (n) => `${n} vs. Nordmark, approx. 16 oz`]) asks(grid(coffee.map(([n, a, b]) => [`${name(n)} ${usd(a)} ${usd(b)}/oz`]))[0])
})
test('Rooms, tickets, cars, plans and phones each have their own way to write a price', () => {
  const page = (...cards) => grid(cards), low = ([lines, ...known], ask, row) => { for (const lists of known) assert.match(top(ranked(lines, ask, [], lists), /^- price[^,]*, lowest/), row, `${lists ? 'known' : 'unknown'}\n${lines.slice(0, 9).join('\n')}\n${ranked(lines, ask, [], lists)}`) }, number = ([lines, ...known], ask, n) => { for (const lists of known) counts(lines, ask, n, lists) }
  // With the cards that the browser has told, and without them.
  const both = (...cards) => { const [lines, known] = page(...cards); return [lines, undefined, known] }
  const inns = [['Fjord Inn', 140, 420], ['Quay Lodge', 95, 475], ['Mill House', 210, 210], ['Moss Hotel', 120, 360], ['Harbor Inn', 99, 594]]
  for (const f of [(a, b) => [`$${a} night`, `$${b} total`], (a, b) => [`$${a} per night $${b} total`], (a, b) => [`$${a + 20} (crossed out) $${a} nightly`, `$${b} total incl. taxes & fees`], (a, b) => [`$${a} night · $${b} total`]]) { const p = both(...inns.map(([n, a, b]) => [`### ${n}`, '4.98 out of 5 average rating, 212 reviews', ...f(a, b)])); low(p, 'which one is the cheapest?', /\$95[^:]*: Quay Lodge/); number(p, 'which ones cost under $130 per night?', 3) }
  for (const f of [(a) => [`£${a} pp`], (a) => [`from £${a} p.p.`], (a) => [`Was from £${a + 30}`, `Now from £${a}pp`]]) low(both(...inns.map(([n, a]) => [`### ${n}`, ...f(a)])), 'which one is the cheapest?', /£95[^:]*: Quay Lodge/)
  // The miles of a car are no part of its price.
  const cars = [['Halden 3', 8200, 110500], ['Nordmark E', 12900, 64200], ['Kiruna 1', 7450, 131000], ['Fjord 2', 15300, 38800], ['Oslo 5', 9990, 88100]], big = (n) => n.toLocaleString('en-US')
  for (const f of [(a, m) => [`$${big(a)} ${big(m)} mi`], (a, m) => [`$${big(a)}`, `${big(m)} mi`], (a, m) => [`${big(m)} mi $${big(a)} $${Math.round(a / 60)}/mo est.`]]) { const p = both(...cars.map(([n, a, m]) => [`### ${n}`, ...f(a, m)])); low(p, 'which car is the cheapest?', /\$7,450: Kiruna 1/); number(p, 'which ones cost under $10,000?', 3) }
  // What is billed each month is no price of the whole, and the whole price of a phone counts more than what it costs each month.
  const plans = [['Starter', 5, 8], ['Team', 12, 15], ['Studio', 34, 41], ['Company', 59, 72], ['Campus', 119, 145]]
  for (const f of [(a, b) => [`$${a} /month $${b} billed monthly`], (a, b) => [`$${a} per month`, `$${b} billed monthly`], (a) => [`$${a} per month`, `or $${a * 12 - 1} billed yearly`], (a, b) => [`$${b} (crossed out) $${a}/mo`, `$${a * 12} billed yearly`]]) { const p = page(...plans.map(([n, a, b]) => [`### ${n}`, ...f(a, b), '5 users'])); low(p, 'which plan is the cheapest?', /\$5[^:]*: Starter/); number(p, 'which ones cost under $14?', 2) }
  const phones = [['Halden 8', 999.99, 41.67], ['Nordmark 12', 649, 27.05], ['Kiruna X', 1199.5, 49.98], ['Fjord Mini', 429, 17.88], ['Oslo Pro', 879, 36.63]]
  for (const f of [(a, b) => [`$${b.toFixed(2)}/mo for 24 months`, `Full price: ${usd(a)}`], (a, b) => [`${usd(a)} or $${b.toFixed(2)}/month for 24 months`], (a, b) => [`$${b.toFixed(2)}/mo`, `or ${usd(a)}`]]) { const p = both(...phones.map(([n, a, b]) => [`### ${n}`, '128 GB', ...f(a, b)])); low(p, 'which phone is the cheapest?', /\$429\.00: Fjord Mini/); number(p, 'which ones cost under $900?', 3) }
  // "18,– €", "bisher 11,20 €* 8,20 €*" and a label that stands behind the price before.
  const teas = [['Assam', 18, 21], ['Darjeeling', 24, 29], ['Rooibos', 8, 11], ['Sencha', 15, 19], ['Earl Grey', 13, 16]]
  for (const f of [(a) => [`${a},– €`], (a) => [`CHF ${a}.–`], (a, b) => [`bisher ${b},20 €* ${a},20 €*`], (a, b) => [`${a},20 €`, `Niedrigster Preis der letzten 30 Tage: ${b},20 €`, `1 kg = ${a * 4},80 €`], (a, b) => [`Statt ${b},20 €`, `Jetzt nur ${a},20 €`, 'inkl. MwSt. zzgl. Versand']]) low(both(...teas.map(([n, a, b]) => [`### ${n}`, ...f(a, b), 'In den Warenkorb'])), 'which tea is the cheapest?', /8[^:]*: Rooibos/)
})
test('One very long line, such as the data of a picture, does not hold up the comparison', () => {
  const goods = ['Alta', 'Boden', 'Fjord', 'Inari', 'Kemi', 'Lofoten'].flatMap((n, i) => [`### ${n}`, `$${20 - i}.00`, `$0.${30 + i} per oz`])
  for (const s of ['1', '1.', '12,15,', ' ', '(', '- ', 'and ', 'tax ', 'estand', '[', '山川草木', 'x', '$1 / 1 ']) for (const at of [1, 3]) {
    const page = ['# Goods', ...goods.map((l, i) => (i === at ? `${l} ${s.repeat(40000 / s.length)}` : l)), 'Help'], from = Date.now()
    ranked(page, 'which one is the cheapest per ounce?'); within(page, 'which ones cost under $18?')
    assert(Date.now() - from < 5000, `${s} in line ${at}: ${Date.now() - from} ms`)
  }
})
test('"Nova 2" and "Juno 3" are names, and "March 3" is a day', () => {
  const page = (...at) => ['# Tents', ...at.flatMap((n, i) => [n, `Kite ${i + 4}`, `$${[252, 311, 199, 455][i]}`, 'Add to cart'])], first = (p) => top(ranked(p, 'which one is the cheapest?'), /^- price[^,]*, lowest/)
  assert.match(first(page('Nova 2', 'Mars 5', 'Juno 3', 'Octavia 1')), /: Juno 3, Kite 6/); assert.match(first(page('March 3', 'May 5', 'Mai 12', '4 Dec')), /: Kite 6, Mai 12/); assert.match(first(page('12 octobre', '3 mars', '4 novembre', '9 juin')), /: Kite 6, 4 novembre/)
})
test('A night, a stay and a month have prices of their own', () => {
  const inns = [['Fjord', 129, 387, 159], ['Oslo', 249, 498, 290], ['Alta', 99, 396, 120], ['Narvik', 189, 189, 219], ['Bodo', 79, 553, 99]], $ = (n) => `$${n}`
  const forms = [(n, night, all) => [`### ${n}`, `${$(night)} per night`, `${$(all)} total`], (n, night, all, old) => [`### ${n}`, `${$(old)} ${$(night)} per night`, `${$(all)} total`], (n, night, all, old) => [n, $(old), `${$(night)} nightly`, `${$(all)} total`, 'Book']]
  for (const form of forms) {
    const page = ['# Inns', ...inns.flatMap((x) => form(...x)), 'Help'], is = (ask, row) => assert.match(top(ranked(page, ask), /^- price[^,]*, lowest/), row, `${ask}\n${form(...inns[0]).join('\n')}`)
    is('which one is the cheapest?', /\$79 (?:per night|nightly): Bodo/); is('which one is the cheapest per night?', /\$79 (?:per night|nightly): Bodo/); is('which one has the lowest total price?', /\$189 total: Narvik/)
    counts(page, 'which ones cost under $130 a night?', 3)
  }
  // Half the price, and the whole stay beside one night of it.
  const half = (f) => top(ranked(['# Inns', ...[[200, 100], [150, 120], [180, 90], [300, 145], [110, 95]].flatMap(([old, now], i) => [`### ${inns[i][0]}`, ...f(old, now)])], 'which one is the cheapest?'), /^- price[^,]*, lowest/)
  for (const f of [(old, now) => [`$${old} $${now} per night`], (old, now) => [`$${old}`, `$${now} per night`], (old, now) => [`$${old} $${now} per person`]]) assert.match(half(f), /\$90 per \w+: Alta/)
  for (const month of [(p) => `${$(p)}/month`, (p) => `or ${$(p)}/mo. for 24 mo.`]) {
    const page = ['# Phones', ...[['Kite 5', 411, 12], ['Nova 2', 252, 31], ['Pell 8', 301, 9], ['Suri 3', 455, 25]].flatMap(([n, all, p]) => [`### ${n}`, $(all), month(p)])]
    assert.match(top(ranked(page, 'which one is the cheapest?'), /^- price[^,]*, lowest/), /\$252: Nova 2/); assert.match(top(ranked(page, 'which one is the cheapest per month?'), /^- price[^,]*, lowest/), /\$9\/mo[^:]*: Pell 8/)
  }
})
test('Stars, and ages in words', () => {
  const rated = cards(['Fjord 2', '★ 4.2 (88)', '$199'], ['Oslo 3', '★ 4.9 (12)', '$149'], ['Alta 2', '★ 3.8 (240)', '$179'], ['Moss 1', '★ 4.4 (31)', '$99'], ['Birch 4', '★ 4.6 (57)', '$229'])
  best(rated, 'which tent has the best rating?', 'rating, highest: 4.9: Oslo 3'); best(rated, 'the cheapest tent with a rating over 4.3', 'price, lowest: $99: Moss 1')
  const posts = cards(['Harbor lights', 'by Yara', 'just now'], ['Hill walk', 'by Orin', '2 hours ago'], ['Old mills', 'by Pell', 'yesterday'], ['Bridges', 'by Suri', '5 minutes ago'], ['Birds', 'by Vela', '3 days ago'])
  best(posts, 'the newest post', '\n1. 0 minutes: Harbor lights'); best(posts, 'which post was added most recently?', '\n1. 0 minutes: Harbor lights'); best(posts, 'the oldest post', '\n1. 3 days: Birds')
})
// How good something is, and how many people have said so: both are called ratings, reviews or stars.
const GOODS = [['Fjord 2', '4.12', '1,204', 48], ['Oslo 3', '4.41', '318', 129], ['Bodo 3', '3.87', '9,031', 19], ['Alta 2', '4.05', '77', 75], ['Moss 1', '4.33', '2,560', 230], ['Birch 4', '4.21', '640', 88]]
const RATED = {
  stars: (n, r, c, p) => [n, `${r} stars, ${c} ratings`, `$${p}`], average: (n, r, c, p) => [n, `${r} avg rating — ${c} ratings`, `$${p}`], 'out of 5': (n, r, c, p) => [n, `Rated ${r} out of 5`, `${c} customer reviews`, `$${p}`], sign: (n, r, c, p) => [n, `★ ${r} (${c})`, `$${p}`],
  behind: (n, r, c, p) => [n, `${r} out of 5 stars (${c})`, `$${p}`], button: (n, r, c, p) => [n, `${r} out of 5 stars, rating details[7] ${c}[8]`, `$${p}`], link: (n, r, c, p) => [n, `(${c})[8] (${r} out of 5 stars)`, `$${p}`], lines: (n, r, c, p) => [n, `${r} stars`, `(${c})`, `$${p}`], slash: (n, r, c, p) => [n, `${r}/5 (${c})`, `$${p}`], german: (n, r, c, p) => [n, `${r} von 5 Sternen (${c})`, `$${p}`],
  both: ['Tent | Rating | Price', (n, r, c, p) => `${n} | ${r} stars (${c}) | $${p}`],
  Rating: ['Tent | Rating | Ratings | Price', (n, r, c, p) => `${n} | ${r} | ${c} | $${p}`], Number: ['Tent | Price | Number of reviews | Average rating', (n, r, c, p) => `${n} | $${p} | ${c} | ${r}`], Votes: ['Tent | Average | Votes | Price', (n, r, c, p) => `${n} | ${r} | ${c} | $${p}`],
}
const shelf = (form, goods = GOODS) => (Array.isArray(form) ? [T(form[0], ...goods.map((g) => form[1](...g))), []] : cards(...goods.map((g) => form(...g))))
test('"The best rating" goes by the stars, and "the most ratings" by how many there are', () => {
  for (const [name, form] of Object.entries(RATED)) {
    const [page, at] = shelf(form), first = (ask, value, row) => { const t = ranked(page, ask, [], at); assert.match(t, new RegExp(`^Compared by the app over [^]*(?:lowest|highest): ${plain(value)}[^:]*: ${row}\\b`), `${name}: ${ask}\n${t}`); assert(!t.startsWith('Sorted'), ask) }
    for (const ask of ['which tent has the best rating?', 'which one is the best rated?', 'which tent has the highest rating?', 'which tent has the most stars?', 'what is the best rated tent?']) if (!(name === 'Votes' && /stars/.test(ask))) first(ask, '4.41', 'Oslo 3')
    first('which tent has the worst rating?', '3.87', 'Bodo 3'); first('which tent has the most ratings?', '9,031', 'Bodo 3'); first('which tent has the fewest reviews?', '77', 'Alta 2'); first('which tent has the highest number of ratings?', '9,031', 'Bodo 3')
    // A limit belongs to one of the two as well, and both sides of "and" are kept.
    const many = (ask, n) => assert.match(within(page, ask, [], at), new RegExp(`^Counted by the app: the number is ${n}\\. Of 6 rows`), `${name}: ${ask}\n${within(page, ask, [], at)}`)
    many('which tents have a rating over 4.2?', 3); many('which tents have a rating of 4.2 or higher?', 3); many('which tents have more than 1,000 ratings?', 3); many('which tents have at least 4.2 stars and cost under $100?', 1); many('which tents have a rating of at least 4.1 and more than 1,000 reviews?', 2)
    assert.match(totals(page, 'what is the average rating of these tents?', [], at), /^Added up by the app over 6 rows[^\n]*\n- [^\n]*: sum 24\.99[^\n]*, average 4\.17[^\n]*$/, name)
  }
  // The best rated one is not the cheapest one, although the request names an amount.
  for (const form of Object.values(RATED)) { const [page, at] = shelf(form); assert.match(ranked(page, 'what is the best rated tent under $100?', [], at), /^Compared by the app over 4 rows with "[Pp]rice under \$100"\. Use this[^]*highest: (?:Rating )?4\.21[^:]*: Birch 4/) }
  names(hotels, 'the best rated hotel under $200', 'Rating, highest', 'Narvik'); for (const ask of ['what is the best 4 star hotel?', 'what is the best 4 stars hotel?', 'which hotels have the top 2 ratings overall?']) names(hotels, ask, 'Rating, highest', ask.includes('4') ? 'Narvik' : 'Oslo'); names(hotels, 'which hotel has the most stars?', 'Stars, highest', 'Oslo')
  counts(hotels, 'which hotels have at least 4 stars and cost under $200?', 2)
  // "Or" lets in more rows than those that keep to both.
  silent(hotels, 'which hotels have at least 5 stars or cost under $100?')
})
test('Whether a column says how good something is or how many have rated it goes by its name and its numbers', () => {
  const some = GOODS.map((g) => g[1]), many = GOODS.map((g) => g[2]), share = ['81%', '94%', '77%', '80%', '91%', '90%'], score = share.map((x) => x.slice(0, 2)), five = (sign) => [4, 5, 2, 3, 1, 4].map((n) => `${n}${sign}5`), dates = GOODS.map((_g, i) => `${i + 3} Mar 2031`)
  // The best one, and the one with the most ratings. '': the app says that these rows do not tell that. null: it says nothing.
  for (const [head, l, good, most] of [
    ['Reviews', some, '4.41', ''], ['Reviews', five('/'), '5/5', ''], ['Reviews', five(' out of '), '5 out of 5', ''], ['Critic reviews', share, '94%', ''], ['Review score', score, '94', ''], ['Vote average', score, '94', ''], ['Points', score, '94', null],
    ['Reviews', ['1.2K', '318', '9K', '77', '2.5K', '640'], '', '9K'], ['Reviews', ['1.2K', '3.1K', '9.4K', '7.7K', '2.5K', '6.4K'], '', '9.4K'], ['Rating count', many, '', '9,031'], ['People', many.map((x) => `${x} raters`), '', '9,031 raters'], ['Votes', many, null, '9,031'], ['Average', some, null, null], ['Last review', dates, null, null], ['Cost per review', GOODS.map((g) => `$${g[3]}`), null, null],
  ]) for (const [ask, value, other] of [['which tent has the best rating?', good, 'how many ratings there are, and not how good they are'], ['which tent has the most ratings?', most, 'how good the ratings are, and not how many there are']]) {
    const text = ranked(T(`Tent | ${head} | Price`, ...GOODS.map(([n, , , p], i) => `${n} | ${l[i]} | $${p}`)), ask), say = `${head} ${l[0]}: ${ask}\n${text}`
    if (value === null) assert.equal(text, '', say); else assert.match(text, value ? new RegExp(`^Compared by the app over 6 rows\\. Use this[^\\n]*\\n- ${head}, lowest: [^\\n]*\\n- ${head}, highest: ${plain(value)}: `) : new RegExp(`^Checked by the app: these rows only say ${other}\\.`), say)
  }
})
test('Of two columns of a kind the words of the request pick one, and without such a word both are shown', () => {
  const films = T('Film | Critic score | User score | Critic reviews | User reviews | Year', ...GOODS.map(([n, r, c], i) => `${n} | ${Math.round(r * 20)} | ${i % 3 ? (9.4 - i * 0.7).toFixed(1) : '-'} | ${[40, 57, 74, 41, 58, 75][i]} | ${c} | ${2026 + i}`))
  const plans = T('Plan | Monthly price | Yearly price', 'Solo | $9 | $90', 'Team | $19 | $210', 'Studio | $49 | $430', 'Trial | $12 | $80')
  for (const [page, ask, first] of [[films, 'which film has the best critic score?', 'Critic score, lowest: 77: Bodo 3'], [films, 'which film has the best user score?', 'User score, lowest: 5.9: Birch 4'], [films, 'which film has the most user reviews?', 'User reviews, lowest: 77: Alta 2'], [plans, 'which plan has the lowest yearly price?', 'Yearly price, lowest: $80: Trial']]) assert(ranked(page, ask).includes(` rows. Use this instead of judging by eye:\n- ${first} `), `${ask}\n${ranked(page, ask)}`)
  for (const [ask, kind] of [['which film has the best score?', 'score'], ['which film is the best rated one?', 'score'], ['which film has the most reviews?', 'reviews']]) assert.match(ranked(films, ask), new RegExp(`\nBy Critic ${kind}, highest first:\n[^]*\nBy User ${kind}, highest first:\n`), ask)
  assert.match(within(films, 'which films have a rating over 7?'), /\n- Critic score over 7: 6 of 6: [^\n]*\n- User score over 7: 2 of 4: Oslo 3 [^\n]*; Bodo 3 [^\n]*$/)
  assert.match(totals(films, 'what is the average score of these films?'), /\n- Critic score: sum 499, [^\n]*\n- User score: sum [^\n]*$/); assert.match(totals(films, 'how many reviews are there in total?'), /\n- Critic reviews: sum 345, [^\n]*\n- User reviews: sum 13,830, /)
  // A year is no rating.
  assert.match(ranked(T('Film | Reviews | Year', ...GOODS.map(([n, , c], i) => `${n} | ${c} | ${2026 + i}`)), 'which film has the best rating?'), /^Checked by the app: these rows only say how many ratings there are/)
})
test('However the best rated one is asked for, it is the same one, and the best selling one goes by what was sold', () => {
  const asks = {
    '4.41': ['which is the highest-rated tent?', 'which tent is rated the highest?', 'which tent is rated best?', 'which tent do customers rate the highest?', 'what is the most highly rated tent?', 'show me the top-rated tent', 'which is the best-reviewed tent?', 'which tent has the best reviews?', 'which tent has the most positive reviews?', 'what is the best tent by rating?'],
    '3.87': ['which is the lowest-rated tent?', 'which tent is rated the worst?', 'which tent is the least well reviewed?', 'which tent has the most negative reviews?'], '9,031': ['which tent was reviewed the most?', 'which tent has been reviewed most often?', 'which tent was rated by the most people?'],
  }, row = { 4.41: 'Oslo 3', 3.87: 'Bodo 3', '9,031': 'Bodo 3' }
  for (const form of ['stars', 'behind', 'Rating']) for (const [value, list] of Object.entries(asks)) for (const ask of list) { const [page, at] = shelf(RATED[form]), text = ranked(page, ask, [], at); assert.match(text, new RegExp(`^(?:Compared|Sorted) by the app over 6 rows[^]*?(?:(?:lowest|highest): |\\n1\\. (?:Rating )?)${plain(value)}[^:]*: ${row[value]}\\b`), `${form}: ${ask}\n${text}`) }
  const sold = [310, 95, 720, 60, 1410, 205], pages = [cards(...GOODS.map(([n, r, c, p], i) => [n, `${r} stars (${c})`, `$${p}`, `${sold[i]} sold`])), [T('Tent | Rating | Sold | Price', ...GOODS.map(([n, r, , p], i) => `${n} | ${r} | ${sold[i]} | $${p}`)), []]]
  for (const [page, at] of pages) for (const [ask, value, name] of [['which is the best selling tent?', 1410, 'Moss 1'], ['which tent is the best-seller?', 1410, 'Moss 1'], ['which tent sells best?', 1410, 'Moss 1'], ['which tent has sold the most?', 1410, 'Moss 1'], ['which tent sells the least?', 60, 'Alta 2']]) { const text = ranked(page, ask, [], at); assert.match(text, new RegExp(`^(?:Sorted by the app over 6 rows, by sold, [^]*?\\n1\\. |Compared by the app over 6 rows[^\\n]*\\n- sold, [^]*?(?:lowest|highest): )${value}[^:]*: ${name}\\b`, 'i'), `${ask}\n${text}`) }
  // How good something is, or what it costs, does not say how well it sells.
  for (const ask of ['which is the best selling tent?', 'which tent sells best?']) for (const form of ['stars', 'Rating']) { const [page, at] = shelf(RATED[form]); assert.equal(ranked(page, ask, [], at), '', ask) }
})
test('Goods without a rating yet are left out, and the others are compared', () => {
  const some = GOODS.map(([n, r, c, p], i) => [n, i % 3 ? r : '', c, p]), page = (...parts) => [['# Tents', '', ...some.flatMap(([n, r, c, p]) => parts.flatMap((x) => (x === 'name' ? [`### ${n}`, ''] : x === 'price' ? [`$${p}.00`, ''] : x === 'stars' ? (r ? [`${r} out of 5 stars (${c})`, ''] : []) : [x, ''])))], []]
  const forms = {
    cards: cards(...some.map(([n, r, c, p]) => [n, r ? `${r} stars, ${c} reviews` : 'No reviews yet', `$${p}`])), table: [T('Tent | Rating | Price', ...some.map(([n, r, c, p]) => `${n} | ${r ? `${r} (${c})` : '-'} | $${p}`)), []], lines: [['# Tents', ...some.map(([n, r, c, p]) => `- ${n} ${r ? `★ ${r} (${c}) ` : ''}$${p}`)], []],
    // A fetched page does not say where its cards begin. Their headings do.
    above: page('name', 'Two poles and a bag', 'It keeps out the rain', 'stars', 'price'), below: page('name', 'price', 'stars', 'Add to cart'),
  }
  for (const [name, [l, at]] of Object.entries(forms)) {
    assert.match(ranked(l, 'which tent has the best rating?', [], at), /^Compared by the app over 6 rows\. Use this[^]*\n- [^\n]*lowest: 3\.87[^:]*: [^\n]*Bodo 3[^\n]* \(2 rows without such a number are not compared\)\n- [^\n]*highest: 4\.41[^:]*: [^\n]*Oslo 3/, name)
    assert.match(within(l, 'which tents have a rating over 4.2?', [], at), /^Counted by the app: the number is 3\. Of 4 rows, 3 have /, name); assert.match(within(l, 'which tents have at least 4 stars and cost under $100?', [], at), /^Counted by the app: the number is 1\. [^]*Birch 4/, name)
    // One of the two tents under $50 has a rating.
    counts(l, 'which tents have at least 3.5 stars and cost under $50?', 1, at); counts(l, 'which tents have at least 4 stars and cost under $50?', 0, at)
    assert.match(totals(l, 'what is the average rating of these tents?', [], at), /^Added up by the app over 4 rows \(2 without a number there\)[^\n]*\n- [^\n]*: sum 16\.82[^\n]*, average 4\.2[01][^\n]*$/, name); assert.equal(totals(l, 'what is the average weight of these tents?', [], at), '', name)
    // For the price, these gaps do not matter.
    assert.doesNotMatch(ranked(l, 'which tent is the cheapest?', [], at), /without such a number/, name)
  }
  // Neither the first card nor anything behind the last one tells here whose the stars between two cards are, also not on a page where the browser found no cards. Where it knows them, all is clear.
  const [next] = page('stars', 'name', 'price', 'Add to cart'), [told, on1] = cards(...some.map(([n, r, c, p]) => [...(r ? [`${r} out of 5 stars (${c})`] : []), n, `$${p}.00`, 'Add to cart']))
  for (const lists of [undefined, []]) assert.match(ranked(next, 'which tent has the best rating?', [], lists), /^Checked by the app: these rows do not tell which rating belongs to which of them\. So say/)
  assert.match(ranked(told, 'which tent has the best rating?', [], on1), /\n- star, highest: 4\.41 stars: [^\n]*Oslo 3/); assert.match(ranked(next, 'which tent is the cheapest?'), /\n1\. \$19\.00: Bodo 3, Add to cart\n/)
  const [first] = page('price', 'stars', 'name'); assert.match(ranked(first, 'which tent is the cheapest?'), /\n1\. \$19\.00: Bodo 3, 3\.87/); assert.match(ranked(first, 'which tent has the best rating?'), /\n- star, highest: 4\.41 stars: Oslo 3, \$129\.00/)
  const [yet, on] = forms.cards; assert.match(ranked(yet, 'which tent has the most reviews?', [], on), /\n- review, lowest: 318 reviews: Oslo 3, [^\n]* \(2 rows without such a number are not compared\)\n- review, highest: 9,031 reviews: Bodo 3, /); assert.match(within(yet, 'which tents have more than 500 reviews?', [], on), /3 (?:of 4 rows )?have review over 500 reviews: Bodo 3, [^;]*; Moss 1, [^;]*; Birch 4, /)
  // "Rated 4.6" on some and "4.6 stars" on the others are one rating. What goes up to 10, and the stars that a hotel has by itself, are not, and the app takes neither half for the whole.
  const two = (rated, stars) => cards(...GOODS.map(([n, r, , p], i) => [n, i % 3 ? stars(r) : rated(r), `$${p}`])), [both, on2] = two((r) => `Rated ${r} out of 5`, (r) => `${r} stars`)
  assert.match(ranked(both, 'which tent has the best rating?', [], on2), /^Compared by the app over 6 rows\. Use this[^]*lowest: 3\.87 stars: Bodo 3[^]*highest: 4\.41 stars: Oslo 3/); assert.match(within(both, 'which tents have a rating over 4.2?', [], on2), /the number is 3\. Of 6 rows/)
  for (const [half, those] of [two((r) => `Rated ${(2 * r).toFixed(1)} out of 10`, (r) => `${r} stars`), two((r) => `Rated ${r} out of 5`, (r) => `${Math.round(r)} stars`)]) for (const ask of ['which tent has the best rating?', 'which tents have a rating over 4.2?']) assert.equal([within, ranked].map((f) => f(half, ask, [], those)).join(''), '', ask)
  // Where a card has both, each of them stays what it is.
  const [inn, at3] = cards(...GOODS.map(([n, r, , p], i) => [n, `${[3.5, 4, 4.5, 3, 5, 4][i]} stars`, `Rated ${r} out of 5`, `$${p}`])); assert.match(ranked(inn, 'which hotel has the best rating?', [], at3), /, by rating, highest first\.[^\n]*\n1\. 4\.41: Oslo 3, [^]*\n6\. 3\.87: Bodo 3, /)
  // All hotels have stars, and only some a rating by their guests.
  const inns = T('Hotel | Stars | Rating | Price', 'Fjord | 4 | 8.4 | $129', 'Oslo | 5 | - | $249', 'Alta | 3 | 7.9 | $99', 'Narvik | 4 | - | $189', 'Bodo | 3 | 6.9 | $79')
  names(inns, 'which hotel has the best rating?', 'Rating, highest', 'Fjord'); counts(inns, 'which hotels have a rating over 8?', 1); counts(inns, 'which hotels have at least 4 stars?', 3)
  assert.match(totals(T('Tent | Rating | Ratings', ...some.map(([n, r, c]) => `${n} | ${r || '-'} | ${c}`)), 'what is the average rating of these tents?'), /^Added up by the app over 4 rows \(2 without a number there\)[^\n]*\n- Rating: sum 16\.82, average 4\.21$/)
  const named = GOODS.map(([n, r, c, p], i) => `- ${i % 2 ? n : `5 Star ${n}`} ★ ${r} (${c}) $${p}`); assert.match(within(named, 'which ones have at least 4.2 stars?'), /^Counted by the app: the number is 3\. Of 6 rows, 3 have rating at least 4\.2/)
})
test('A card that has a line more or less than the others keeps its own name, price and rating', () => {
  const goods = [...GOODS, ['Slate 2', '4.02', '58', 64], ['Vela 1', '3.95', '412', 152], ['Suri 5', '4.61', '97', 205], ['Pell 2', '3.99', '233', 41]], asks = { 'which tent is the cheapest?': ['$19.00', 'Bodo 3'], 'which tent is the most expensive?': ['$230.00', 'Moss 1'], 'which tent has the best rating?': ['4.61', 'Suri 5'] }
  const layouts = [['sale', 'name', 'stars', 'price', 'button'], ['name', 'price', 'stars', 'button'], ['name', 'text', 'price', 'stars'], ['price', 'stars', 'name'], ['price', 'name'], ['stars', 'name', 'price', 'button'],
    // Longer ones, and a card that is one link as a whole: "[![Oslo 3](picture)" above it and "](address)" below it.
    ['sale', 'maker', 'name', 'text', 'stars', 'price', 'left', 'post', 'button'], ['name', 'maker', 'text', 'price', 'left', 'stars', 'post', 'button'], ['open', 'name', 'stars', 'price', 'close'], ['open', 'name', 'price', 'stars', 'close', 'button']], around = [[['# Tents'], ['Help']], [['# Tents', '24 products'], ['Free delivery over $50']], [['# Tents', '4.6 out of 5 stars (12,000)'], ['### You may also like', 'Help']], [[], []]]
  let all = 0, none = 0
  // odd: the cards that go without a rating, a sentence or a button, or are on sale. entry: on a fetched page "-   " tells where each one begins.
  for (const parts of layouts) for (const entry of [false, true]) for (const blank of [true, false]) for (const head of ['### ', '']) for (const [over, under] of around) for (const odd of [[], [0], [2, 9], [4], [9]]) {
    // A third of all these pages, so that any two of these things still meet.
    if ((entry + blank + (head > '') + around.findIndex(([x]) => x === over) + (odd[0] || 0) + odd.length + layouts.indexOf(parts)) % 3) continue
    const lines = goods.flatMap(([n, r, c, p], i) => parts.map((x) => ({ name: head + n, price: `$${p}.00`, stars: odd.includes(i) ? '' : `${r} out of 5 stars (${c})`, text: odd.includes(i) ? '' : 'It keeps out the rain', button: odd.includes(i) ? '' : 'Add to cart', sale: odd.includes(i) ? 'Sale' : '', maker: ['Nordmark', 'Westfell', 'Kaldor'][i % 3], left: i % 4 ? 'In stock' : `Only ${1 + (i % 5)} left`, post: 'Free delivery', open: `[![${n}](https://halden.example/${i}.jpg)`, close: `](https://halden.example/tents/${i})` })[x]).filter(Boolean).flatMap((l, k) => [(entry ? (k ? '    ' : '-   ') : '') + l, ...(blank ? [''] : [])]))
    const page = [...over.flatMap((l) => (blank ? [l, ''] : [l])), ...lines, ...under.flatMap((l) => (blank ? [l, ''] : [l]))]
    for (const [ask, [value, name]] of Object.entries(asks)) {
      // With the rating of the shop right above the first card, and none on the last one, nobody can tell whose the stars are.
      if (/rating/.test(ask) && (!parts.includes('stars') || (/12,000/.test(over) && odd.includes(9)))) continue
      const text = ranked(page, ask), row = top(text, /cheapest/.test(ask) ? /^- price[^,]*, lowest/ : /expensive/.test(ask) ? /^- price[^,]*, highest/ : /^- star, highest/), say = `${parts} ${head}${blank} ${entry} ${odd} ${over}: ${ask}\n${text}`
      all++; if (!text || /do not tell which (?:rating|name) belongs to which/.test(text)) none++; else assert(row.includes(value) && row.includes(name) && !goods.some(([n]) => n !== name && row.includes(n)), say)
      if (entry) assert(/^(?:Sorted|Compared)/.test(text), say)
    }
  }
  assert(none < all * 0.02, `${none} of ${all}`)
})
// The same dice in every run.
const dice = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
test('Shops, news and films of which each card has other lines, or lacks the asked number, keep their own names', () => {
  const NAMES = ['Kite 2.1 brings a faster map', 'Why ropes break in the cold', 'The harbor of Narvik opens again', 'A winter without snow', 'Small boats and big waves', 'How bridges sing', 'Ten lamps for a long night', 'Birds return to the old mill', 'What Yara learned at sea', 'Fern sells its last tent', 'Moss on every roof', 'The quiet street']
  const SAID = ['It took 14 people three days to get there.', 'Nobody in the village had expected it.', 'In 2029 the river froze for the first time, and the boats stayed on land until spring.', 'A look at what comes next.', 'More than 200 readers sent us their pictures.'], MONTH = ['January', 'March', 'May', 'August', 'October', 'December'], url = 'https://halden.example/'
  // The lines of a card in the ways that websites have them. What stands in brackets is only there on some of the cards. no: this one lacks the number that is asked for.
  const forms = {
    comments: [
      (c) => [`[${c.t}](/news/${c.i})`, [`[![${c.t}](${url}${c.i}.jpg)](/news/${c.i})`], `${c.d} ${c.m} 07:05 PM - [${c.topic}](/topic/${c.topic})${c.no ? '' : ` - [${c.n} Comments](/forum/${c.i})`}`, [c.text]],
      (c) => [[`[![${c.picture}](${url}${c.i}.webp)](/${c.i}/)`], `## [${c.t}](/${c.i}/)`, [c.text], `${c.by} – ${c.d}/3/2030${c.no ? '' : ` | [${c.n}](/${c.i}/#comments "${c.n} comments")`}`],
      (c) => ['[', `![${c.by}](${url}${c.by[0]}.jpg)`, `](/author/${c.by[0]})`, `[${c.by}](/author/${c.by[0]}) _wrote_`, `## [${c.t}](/2030/${c.i}/)`, '-   4 min read', ...(c.no ? [] : [`-   [${c.n} comments](/2030/${c.i}/#comments)`]), [`${c.m} ${c.d}, 2030 — ${c.text}`]],
    ],
    price: [
      (c) => ['[', [`![${c.picture}](${url}${c.i}.jpg)`], `## ${c.t}`, [c.text], c.no ? 'Sold out' : `$${c.n}.00`, `](/shop/${c.i})`],
      (c) => [`[![${c.t}](${url}${c.i}.jpg)](/shop/${c.i})`, [c.by], `[${c.t}](/shop/${c.i})`, [c.text], c.no ? 'Sold out' : `$${c.n}.00`, ['Add to cart']],
      // One link ends and the next one begins on the same line.
      (c, end) => [...(c.i ? [] : ['[']), [`![](${url}${c.i}.jpg)`], c.t, `${c.m} ${c.d}, 2029`, [c.topic], c.no ? 'Sold out' : `$${c.n}.00`, `](/app/${c.i})${end ? '' : '['}`],
      ...[(c) => `### ${c.t}`, (c) => `[${c.t}](${url}${c.i})`, (c) => c.t].flatMap((name) => [['sale', name, 'maker', 'room', 'price', 'left', 'post', 'cart'], [name, 'price', 'maker', 'room', 'left', 'cart'], ['sale', 'price', name, 'maker', 'room', 'left', 'cart'], [name, 'maker', 'colour', 'room', 'text', 'price', 'cart']].map((parts) => (c) => parts.map((x) => (x === name ? name(c) : x === 'price' ? `$${c.n}.00` : [c[x]])))),
    ],
    metascore: [(c) => ['[', `![${c.t}](${url}${c.i}.jpg)`, ['![must see](/badge.svg)'], `### ${c.i + 1}\\. ${c.t}`, `${c.m} ${c.d}, 2029  •  Rated ${'EMT'[c.i % 3]}`, [c.text], ...(c.no ? [] : [`${c.n} Metascore`]), [c.topic], `](/film/${c.i}/)`]],
  }
  const asks = { comments: [['Which story has the most comments?', true], ['Which story has the fewest comments?', false]], price: [['Which one is the cheapest?', false], ['Which one is the most expensive?', true]], metascore: [['Which film has the highest metascore?', true]] }
  let all = 0, none = 0
  for (const [key, ways] of Object.entries(forms)) ways.forEach((lines, way) => {
    for (let seed = 1; seed <= 16; seed++) {
      const roll = dice(seed * 7919 + way * 131 + key.length), one = (l) => l[Math.floor(roll() * l.length)], used = new Set(), number = () => { let n; do n = 2 + Math.floor(roll() * 97); while (used.has(n)); used.add(n); return n }
      const share = one([0.3, 0.5, 0.7, 0.9]), entry = way < 3 && roll() < 0.3 && !(key === 'price' && way === 2), blank = roll() < 0.5, [over, under] = one([[[], []], [['# Halden Post', '24 stories', '[Sign up](/signup)'], ['Help', 'About us']], [['# Latest', '[All topics](/topics)'], ['[Next page](/page/2)', 'Follow us', '© 2030 Halden Post']]])
      const goods = [...NAMES].sort(() => roll() - 0.5).slice(0, 8 + Math.floor(roll() * 5)).map((t, i) => ({ t, i, n: number(), no: seed % 2 > 0 && way < 3 && roll() < 0.15, d: 1 + Math.floor(roll() * 28), m: one(MONTH), topic: one(['Science', 'Travel', 'Boats']), by: one(['Orin Vale', 'Yara Quist', 'Suri Pell']), picture: one(['A boat in the fog', 'An old lamp', 'Hands that hold a rope', 'A frozen river', 'Empty chairs']), text: one(SAID), sale: 'Sale', maker: one(['Nordmark', 'Westfell', 'Kaldor']), room: `Room for ${1 + Math.floor(roll() * 6)} people`, left: one(['In stock', 'In stock', 'Only 2 left']), post: 'Free delivery', cart: 'Add to cart', colour: one(['Red', 'Sand', 'Grey']) }))
      const cards = goods.flatMap((c) => lines(c, c === goods.at(-1)).flatMap((l) => (!Array.isArray(l) ? [l] : roll() < share ? l : [])).map((l, k) => (entry ? (k ? '    ' : '-   ') : '') + l)), page = [...over, ...cards, ...under].flatMap((l) => (blank ? [l, /^(?: {4}|- {3})/.test(l) ? '    ' : ''] : [l]))
      for (const [ask, up] of asks[key]) {
        const own = goods.filter((c) => !c.no).sort((a, b) => (up ? b.n - a.n : a.n - b.n))[0], text = ranked(page, ask), row = top(text, new RegExp(`^- ${key.replace(/s$/, '')}, ${up ? 'highest' : 'lowest'}`, 'i'))
        all++; if (!row.includes(own.t)) none++; assert(!goods.some((c) => c !== own && row.includes(c.t)), `${key} ${way} ${seed}: ${ask} It is ${own.t}, ${own.n}.\n${text}\n\n${page.join('\n')}`)
      }
    }
  })
  assert(none < all * 0.05, `${none} of ${all}`)
})
test('The best rated, the quickest and the most discussed one are found also where only some have a price, a rating or sizes', () => {
  const ONE = ['Yara', 'Orin', 'Pell', 'Suri', 'Vela', 'Moss', 'Birch', 'Slate', 'Quill', 'Ember', 'Tansy', 'Wren', 'Kemi', 'Hazel', 'Cedar', 'Maple'], at = (n) => `/x/${n.toLowerCase().replace(/\W+/g, '-')}`
  const called = [(n) => n, (n, i) => `Nova ${i + 12}`, (n, i) => `Nova ${i + 12} Pro`, (n, i) => (i % 4 === 3 ? n : `Nova ${n}`), (n, i) => `${n} Roast ${[8, 12, 16, 24][i % 4]} oz`]
  const looks = [(n) => [`### ${n}`], (n) => [n], (n) => [`**${n}**`], (n) => [`### [${n}](${at(n)})`], (n) => [`[${n}](${at(n)})`], (n) => [`![${n}](/p/1.gif)`, `### ${n}`], (n) => [`![${n}](/p/1.gif)`, `**${n}**`]]
  const rates = [(g) => [`${g.r} stars`], (g) => [`${g.r} stars${g.c % 3 ? '' : ` (${g.c})`}`], (g) => [`${g.r} stars${g.c % 3 ? '' : ` · ${g.c} reviews`}`], (g) => [`${g.r} out of 5 stars (${g.c})`], (g) => [`${g.r} stars`, `${g.c} reviews`], (g) => [`Rated ${g.r} out of 5 stars by ${g.c} people`], (g) => [`${g.r} stars`, `Rated ${g.r} of 5 stars by ${g.c} people`]]
  const prices = [(g) => [usd(g.p)], (g) => [`from ${usd(g.p)}`], (g) => [`Was ${usd(g.p + 3)}`, usd(g.p)], (g) => [usd(g.p), '$1.15/oz']], instead = [[], ['Sold out'], ['See price in cart'], ['Currently unavailable']]
  const sizes = [() => [], () => [], () => ['8 oz', '16 oz', '32 oz'], () => ['12 oz', '24 oz'], (i) => (i % 3 === 1 ? [] : ['8 oz', '16 oz', '32 oz']), (i) => ['8 oz', '12 oz', '16 oz', '32 oz'].slice(i % 2, 2 + (i % 3))]
  const more = [() => [], (g) => [`${g.m} min`], (g) => [`Ready in ${g.m} minutes`], (g) => [`${g.k} comments`], (g) => [`${g.m} min`, `${g.k} comments`]], ends = [() => [], () => ['Add to cart'], (n) => [`View ${n}`], () => ['Read more']]
  const orders = [['name', 'rate', 'more', 'size', 'price', 'end'], ['name', 'price', 'rate', 'size', 'more', 'end'], ['rate', 'name', 'more', 'price', 'size', 'end'], ['price', 'rate', 'more', 'name'], ['name', 'more', 'rate', 'price', 'size', 'end']]
  const lacks = [() => false, (i) => i === 4, (i) => i % 3 === 1, (i) => i % 2 === 1, (i) => i % 3 > 0, () => true]
  let all = 0, none = 0
  for (let seed = 1; seed <= 110; seed++) {
    const roll = dice(seed * 19001), int = (a, b) => a + Math.floor(roll() * (b - a + 1)), one = (l) => l[int(0, l.length - 1)], mix = (l) => [...l].map((x) => [roll(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x)
    const call = one(called), look = one(looks), rate = one(rates), price = one(prices), gone = one(instead), size = one(sizes), rest = one(more), end = one(ends), order = one(orders), lack = one(lacks), unrated = one([...lacks.slice(0, 3), () => false]), stars = one([() => +(3 + roll() * 1.7).toFixed(1), () => int(6, 9) / 2])
    const goods = mix(ONE).slice(0, int(7, 16)).map((n, i) => ({ n: call(n, i), r: stars(), c: int(3, 900), m: int(5, 90), k: int(3, 300), p: int(500, 4500) / 100, no: lack(i), yet: unrated(i) })), rated = goods.filter((g) => !g.yet), [best, worst] = mix(rated), [first, last] = mix(goods)
    Object.assign(best, { r: 4.9, c: 940 }); worst.r = 2.8; Object.assign(first, { m: 3, k: 400 }); last.m = 140
    const cards = goods.map((g, i) => { const has = { name: look(g.n), rate: g.yet ? [] : rate(g), price: g.no ? gone : price(g), size: size(i), more: rest(g), end: end(g.n) }; return order.flatMap((x) => has[x]) }), known = seed % 3 === 0, over = ['# Kitchen', `${goods.length} things`]
    let line = over.length
    const lists = known ? [cards.map((c) => [line, (line += c.length) - 1])] : undefined, page = [...over, ...cards.flat(), 'Help'].flatMap((l) => (known ? [l] : [l, '']))
    const named = (s) => goods.filter(({ n }) => new RegExp(`(?<![\\p{L}\\d])${n}(?![\\p{L}\\d])`, 'u').test(s)).map(({ n }) => n).join()
    const is = (ask, key, want) => { const text = ranked(page, ask, [], lists), row = top(text, key).replace(/; then .*/, ''); all++; if (!named(row)) none++; else assert.equal(named(row), want, `${seed} ${known ? 'known' : 'unknown'}: ${ask}\n${text}\n\n${page.join('\n')}`) }
    is('which one has the best rating?', /^- (?:star|rating), highest/, best.n); is('which one has the worst rating?', /^- (?:star|rating), lowest/, worst.n)
    if (/min/.test(rest(first))) { is('which one takes the least time?', /^- min[a-z]*, (?:lowest|shortest)/, first.n); is('which one takes the longest?', /^- min[a-z]*, (?:highest|longest)/, last.n) }
    if (/comments/.test(rest(first))) is('which one has the most comments?', /^- comment, highest/, first.n)
    const text = within(page, 'which ones have at least 4.5 stars?', [], lists); all++; if (!named(text)) none++; else assert.equal(named(text), goods.filter((g) => !g.yet && g.r >= 4.5).map(({ n }) => n).join(), `${seed} ${known ? 'known' : 'unknown'}\n${text}\n\n${page.join('\n')}`)
  }
  assert(none < all * 0.08, `${none} of ${all}`)
})
test('What stands on a card twice, a long name behind "View", seven numbers, and the address of a link', () => {
  const goods = [['Yara', 4.4, 31, 212], ['Orin', 3.9, 12, 87], ['Pell', 4.9, 44, 140], ['Suri', 3.1, 25, 305], ['Vela', 4.2, 9, 61], ['Moss', 2.8, 52, 18], ['Birch', 4.6, 38, 96], ['Slate', 3.6, 17, 143]], wide = (l) => l.flatMap((x) => [x, ''])
  const is = (form, ask, key, want, lack = () => false) => { const page = wide(['# Kitchen', '8 things', ...goods.flatMap((g, i) => form(...g, i).filter((l) => !lack(l, i))), 'Help']), text = ranked(page, ask), row = top(text, key); assert.equal(goods.map(([n]) => n).filter((n) => row.includes(n)).join(), want, `${page.join('\n')}\n${ask}\n${text}`) }, best = /^- star, highest/, worst = /^- star, lowest/
  for (const lack of [() => false, (l, i) => /^\$/.test(l) && i % 3 === 1, (l, i) => /^\$/.test(l) && i % 2 === 1]) {
    // The size in a name stands on the picture, in the heading and on the button, and the rating once more in other words.
    for (const form of [(n, r, k) => [`![${n} Roast 12 oz](/p.gif)`, `### ${n} Roast 12 oz`, `${r} stars`, `$${k}.00`, `View ${n} Roast 12 oz`], (n, r, k) => [`**${n}**`, `${r} stars`, `Rated ${r} of 5 stars by ${k} people`, `$${k}.00`, 'Add to cart'], (n, r, k) => [`${n}`, `$${k}.00`, `${r} stars`, `Rated ${r} out of 5 stars by ${k} people`]]) { is(form, 'which one has the best rating?', best, 'Pell', lack); is(form, 'which one has the worst rating?', worst, 'Moss', lack) }
    // "View" in front of short and long names, and a name at the end of each card: "8 things" above the first one is none.
    is((n, r, k, _c, i) => [`[View ![${n}](/p.gif)${n}${i % 3 ? '' : ' with two lids, a bag and a long wooden spoon'}`, `${r} stars`, `$${k}.00`, `](/x/${n.toLowerCase()})`], 'which one has the best rating?', best, 'Pell', lack)
    is((n, r, k) => [`$${k}.00`, `${r} stars`, `${n}`], 'which one has the best rating?', best, 'Pell', lack)
  }
  // "View Yara" is no second name, some are sold out, only some ratings say how many people gave them, and most names begin with the same maker.
  const at = (n) => `/x/${n.toLowerCase()}`, made = (n, i) => (i % 4 === 3 ? n : `Nova ${n}`)
  for (const form of [
    (n, r, k, c, i) => [...(i === 4 ? [] : [`${r} out of 5 stars (${c})`]), n, `${k} min`, i % 2 ? 'See price in cart' : `$${k}.00`, ...(i % 3 ? ['8 oz', '16 oz', '32 oz'] : []), `View ${n}`],
    (n, r, k, c, i) => (i % 3 === 1 ? [n, 'Sold out', `View ${n}`] : [n, `${r} stars`, `Rated ${r} of 5 stars by ${c} people`, `from $${k}.00`, `View ${n}`]),
    (n, r, k, c, i) => [...(i === 4 ? [] : [`${r} stars`, `Rated ${r} of 5 stars by ${c} people`]), `### [${n}](${at(n)})`, `${k} min`, ...(i % 2 ? ['Currently unavailable'] : [`Was $${k + 3}.00`, `$${k}.00`])],
    (n, r, k, c, i) => [`${r} stars${i % 3 ? '' : ` (${c})`}`, `[${n}](${at(n)})`, `from $${k}.00`, ...(i % 3 ? ['8 oz', '16 oz', '32 oz'] : []), 'Add to cart'],
    (n, r, k, c, i) => [made(n, i), `${r} stars`, `$${k}.00`, 'Add to cart'],
    (n, r, k, c, i) => [`[${made(n, i)}](${at(n)})`, ...(i % 3 === 1 ? [] : [`${r} stars`]), `${k} min`, `$${k}.00`],
  ]) { is(form, 'which one has the best rating?', best, 'Pell'); is(form, 'which one has the worst rating?', worst, 'Moss') }
  // "4.5 stars" and "4.5 stars (716)" one after the other belong to two goods.
  const mixed = [['Quill', '5 stars', 'Fjord'], ['Vela', '3.5 stars (96)', 'Halden'], ['Ember', '4.5 stars', 'Kiruna'], ['Wren', '4.5 stars (716)', 'Kiruna'], ['Pell', '3.5 stars', 'Fjord'], ['Yara', '3.5 stars (663)', 'Kiruna'], ['Orin', '2.5 stars (665)', 'Halden']]
  assert.match(top(ranked(wide(['# Kitchen', '7 things', ...mixed.flatMap(([n, r, by]) => [`[${n}](${at(n)})`, r, `by ${by}`]), 'Help']), 'which one has the best rating?'), best), /: \[Quill\]/)
  // The rating of the shop itself belongs to none of them.
  for (const gone of [[], ['Sold out'], ['See price in cart'], ['Currently unavailable']]) {
    const page = wide(['# Kitchen', '4.95 out of 5 stars (12,000)', ...goods.flatMap(([n, r, k], i) => [`### ${n}`, `${r} out of 5 stars (${k})`, ...(i === 5 ? gone : [`$${k}.00`])]), 'Help'])
    for (const [ask, key, n] of [['which one has the best rating?', best, 'Pell'], ['which one has the worst rating?', worst, 'Moss']]) assert.match(top(ranked(page, ask), key), new RegExp(`: ${n}, `), `${gone} ${ask}\n${ranked(page, ask)}`)
  }
  // Above goods that end with their rating it can be the first one as well as the last one, and the other way round. One that looks like none of the others is that of the shop, and so is one that another line keeps apart from them. "8 things" below it is no name.
  const starts = (n, r, k) => [`${r} stars`, `### ${n}`, `${k} min`], ends = (n, r, k) => [`### ${n}`, `${k} min`, `${r} stars`], some = (n, r, k, c, i) => [`${r} stars${i % 3 ? '' : ` (${c})`}`, n, `$${k}.00`]
  for (const [above, form, below, sure] of [[['8 things'], starts, ['4.95 stars']], [['4.95 stars'], ends, []], [['4.95 stars (12,000)'], ends, [], true], [['4.95 stars', '8 things'], ends, [], true], [['4.95 stars (12,000)', '8 things'], some, [], true]]) {
    const text = ranked(wide(['# Kitchen', ...above, ...goods.flatMap((g, i) => form(...g, i)), ...below, 'Help']), 'which one has the best rating?')
    assert.match(sure ? top(text, best) : text, sure ? /: Pell, / : /do not tell which name belongs/, `${above} ${below}\n${text}`)
  }
  // The seventh number of a card counts as well, and "%2F12" in an address is none.
  const comments = /^- comment, highest/
  is((n, r, k, c) => [`### ${n}`, `$${k}.00`, '16 oz', `${r} stars`, `${k * 7} reviews`, `${k} min`, '4 people', `${c} comments`], 'which one has the most comments?', comments, 'Suri')
  const news = goods.flatMap(([n, , k, c]) => [`[${n} opens again](https://halden.example/2030/${k}/${n.toLowerCase()})`, `[Archive](https://old.example/web/3/https%3A%2F%2Fhalden.example%2F2030%2F${k}%2F12-${n.toLowerCase()}-7-days)`, `${k} points by kite${k} 3 hours ago`, `[${c} comments](/item/${k})`]), text = ranked(wide(['# News', ...news, 'Help']), 'which story has the most comments?')
  assert.match(text, /^(?:1\. |- comment, highest: )305 comments: \[Suri opens again\]/m)
})
test('Names that differ only by their number stay with their own price, also beside a card without one', () => {
  const goods = [['Slate 3', 48], ['Slate 7', 129], ['Slate 2', 19], ['Moss 6', 75], ['Moss 1', 230], ['Moss 9', 88]], untold = /^Checked by the app: these rows do not tell which name belongs to which of the numbers\./
  const write = [(n) => `### ${n}`, (n, i) => `[${n}](/p/${i})`, (n, i) => `${n}[${7 + 2 * i}]`, (n) => n, (n, i) => `[![${n}](/${i}.jpg)](/p/${i})`]
  for (const name of write) {
    const page = (card, over = [], under = []) => ['# Tents', ...over, ...goods.flatMap(([n, p], i) => card(name(n, i), `$${p}.00`, i)), ...under, 'Help']
    const own = (lines, n = 'Slate 2') => { const row = top(ranked(lines, 'which tent is the cheapest?'), /^- price[^,]*, lowest/); assert(row.includes(n) && !goods.some(([x]) => x !== n && row.includes(x)), `${lines.join('\n')}\n${row}`) }
    own(page((n, p) => [n, p, 'Add to cart']))
    own(page((n, p) => ['![](/photo.jpg)', p, n, 'Room for 2 people']))
    own(page((n, p) => [n, 'It keeps out the rain and packs down small.', p]))
    // The picture stands below the name that it belongs to, and the number of reviews is no name.
    own(page((n, p) => [n, '![](/photo.jpg)', p, 'Room for 2 people']))
    own(page((n, p, i) => ['![](/photo.jpg)', n, `[${20 + 3 * i} reviews](/p/${i}#reviews)`, p]))
    // Two of each kind under a heading, and what stands around a list.
    own(page((n, p, i) => [...(i % 2 ? [] : [`## ${['Small', 'Large', 'Light'][i / 2]} ones`]), n, p]))
    own(page((n, p) => [p, n], ['24 products', 'Sort by price'], ['[Next page](/tents?page=2)', '© 2030 Halden shop']))
    own(page((n, p) => [n, p], ['24 products'], ['### You may also like', 'Free delivery over $50']))
    // "Sold out" stands in the place of a price, or as a badge beside it.
    own(page((n, p, i) => [n, ...(i % 2 ? ['Sold out'] : []), p])); own(page((n, p, i) => [p, ...(i % 2 ? ['Sold out'] : []), n]))
    for (const no of [0, 2, 5]) {
      const lowest = no === 2 ? 'Slate 3' : 'Slate 2', lines = page((n, p, i) => [n, 'Room for 2 people', ...(i === no ? [] : [p]), 'Add to cart'])
      own(page((n, p, i) => [n, i === no ? 'Sold out' : p, 'Room for 2 people']), lowest)
      // With a name above the first price and one below the last, both sides look alike. A picture or a heading decides.
      if (no < 5 || name === write[4]) own(lines, lowest)
      else assert.match(ranked(lines, 'which tent is the cheapest?'), untold)
    }
  }
  assert.match(ranked(['# Tents', ...goods.flatMap(([n, p]) => [n, `$${p}.00`]), 'Slate 5'], 'which tent is the cheapest?'), untold)
  // What only one card says is not told of the card beside it.
  const few = [['Fjord 2', 199], ['Oslo 3', 249], ['Kiruna 1', 99], ['Alta 4', 149], ['Pell 5', 129]]
  for (const extra of ['New', '4.8 stars', '12 reviews']) for (const at of [0, 1, 3, 4]) for (const card of [(n, p, l) => [n, p, ...l], (n, p, l) => [...l, p, n]])
    assert.match(top(ranked(few.flatMap(([n, p], i) => card(n, `$${p}.00`, i === at ? [extra] : [])), 'which tent is the cheapest?'), /^- price[^,]*, lowest/), /: Kiruna 1(?:, \$99\.00)?$/, `${extra} on card ${at + 1}`)
})
test('Goods that share the words of their names, and cards without a price, are told apart', () => {
  const STEMS = 'Fjord Oslo Bodo Alta Moss Birch Kiruna Slate Vela Suri Pell Orin Yara Halden Narvik Fern'.split(' '), MAKERS = ['Nordmark', 'Westfell', 'Kaldor']
  const SAID = [['It keeps out the rain', 'We took it to the lake', 'Two people can put it up', 'Nobody had expected it to last', 'It packs down to a small bag'], ['for three weeks', 'in the dark', 'after a long walk', 'and it weighs very little', 'even with cold hands']]
  // The ways to write a name, and the lines of a card in their order. Each card has its name, and only some of the other lines.
  const NAME = [(n) => `### ${n}`, (n, i) => `### [${n}](/p/${i})`, (n, i) => `[${n}](https://halden.example/${i})`, (n, i) => `${n}[${10 + 3 * i}]`, (n) => n, (n, i) => `[![${n}](/${i}.jpg)](/p/${i})`]
  const FORMS = ['photo sale NAME maker room PRICE stock post cart', 'NAME PRICE maker room stock cart', 'sale PRICE NAME maker room stock cart', 'NAME maker colour room text PRICE cart', 'photo brand NAME said PRICE quick', 'photo PRICE NAME said brand quick', 'text NAME room PRICE cart', 'NAME PRICE text stock', 'photo PRICE text NAME colour stock', 'NAME text PRICE'].map((f) => f.split(' '))
  const AROUND = [[[], []], [['# Tents', '24 products', 'Sort by price'], ['Help', 'About us']], [['[Halden shop](/)', '[Tents](/tents)', '[Lamps](/lamps)', '# All tents'], ['[Next page](/tents?page=2)', '© 2030 Halden shop']], [['# Tents'], ['### You may also like', 'Free delivery over $50']]]
  const lost = [], wrong = []; let all = 0
  for (let seed = 1; seed <= 300; seed++) {
    const roll = dice(seed * 7919), up = (n) => Math.floor(roll() * n), one = (l) => l[up(l.length)], form = one(FORMS), name = one(NAME), [over, under] = one(AROUND), share = one([0.3, 0.5, 0.7, 0.9, 1]), stems = one([2, 4, 16]), gap = one([0, 0, 0.15]), sold = roll() < 0.5, parted = roll() < 0.25 && 2 + up(4)
    const some = [...STEMS].sort(() => roll() - 0.5).slice(0, stems), names = new Set(), prices = new Set(), count = 7 + up(8)
    while (names.size < count) names.add(`${one(some)} ${stems === 16 && roll() < 0.5 ? one(['Tent', 'Dome', 'Shelter', 'Tarp']) : 1 + up(20)}`)
    while (prices.size < count) prices.add(10 + up(400))
    const goods = [...names].map((n, i) => ({ n, i, p: [...prices][i], no: roll() < gap })), own = goods.filter((g) => !g.no).sort((a, b) => a.p - b.p)
    const other = { sale: () => 'Sale', maker: () => one(MAKERS), room: () => `Room for ${1 + up(6)} people`, stock: () => one(['In stock', 'In stock', `Only ${1 + up(5)} left`]), text: () => SAID.map(one).join(' ') + '.', post: () => 'Free delivery', colour: () => one(['Red', 'Green', 'Sand', 'Grey']), cart: () => 'Add to cart', brand: () => { const m = one(MAKERS); return `[${m}](/brand/${m.toLowerCase()})` }, quick: (i) => `[Quick view](/quick/${i})`, said: (i) => `[${2 + up(300)} reviews](/p/${i}#reviews)`, photo: (i) => `![](/photo/${i}.jpg)` }
    const page = [...over, ...goods.flatMap((g) => [...(parted && g.i % parted === 0 ? [`### ${['Small', 'Large', 'Light', 'Warm', 'Old', 'New', 'Wide'][g.i / parted]} ones`] : []), ...form.flatMap((x) => (x === 'NAME' ? [name(g.n, g.i)] : x === 'PRICE' ? (g.no ? (sold ? ['Sold out'] : []) : [`$${g.p}.00`]) : roll() < share ? [other[x](g.i)] : []))]), ...under]
    for (const [ask, g, key] of [['which tent is the cheapest?', own[0], /^- price[^,]*, lowest/], ['which tent is the most expensive?', own.at(-1), /^- price[^,]*, highest/]]) {
      const text = ranked(page, ask), row = top(text, key).replace(/, under "[^"]*"$/, ''), has = (n) => new RegExp(`(?<![\\p{L}\\d])${n}(?![\\p{L}\\d])`, 'u').test(row), say = `${seed}: ${ask} It is ${g.n}, $${g.p}.\n${text}\n\n${page.join('\n')}`
      all++; if (goods.some((x) => x !== g && has(x.n))) wrong.push(say); else if (!has(g.n)) lost.push(say)
    }
  }
  // Where the page does not tell it, the app says so, and a few of these pages stay unclear.
  assert(wrong.length <= 6, `${wrong.length} of ${all}, such as ${wrong[0]}`); assert(lost.length <= all * 0.06, `${lost.length} of ${all}, such as ${lost[0]}`)
})
test('A link around the whole card, bold letters and a picture tell where a card ends', () => {
  const goods = [['Fjord Pell', 205], ['Pell Slate', 173], ['Harbor Tide', 234], ['Fjord Tide', 62], ['Birch Ember', 37], ['Vela Kiruna', 88]], ask = 'which tent is the cheapest?', to = (n) => `](https://halden.example/p/${n.toLowerCase().replace(' ', '-')})`
  const is = (page, name) => { const text = ranked(page, ask), row = top(text, /^- price[^,]*, lowest/); assert(new RegExp(`\\$37\\.00: (?:[^$]*, )?(?:\\*\\*)?${name}(?![^,|]*\\d)`).test(row) && !goods.some(([n]) => n !== name && row.includes(n)), `${text}\n\n${page.join('\n')}`) }
  // "](address)[" stands between two cards. What stands below the last one, and a card without a price, change nothing.
  const joined = (list, form) => list.flatMap(([n, p], i) => [...(i ? [] : ['[']), ...form(n, p), to(n) + (i < list.length - 1 ? '[' : '')]), plain = (n, p) => [n, ...(p ? [`$${p}.00`] : [])]
  for (const form of [plain, (n, p) => plain(`### ${n}`, p), (n, p) => plain(n, p).reverse()]) for (const list of [goods, [...goods, ['Alta Cedar', 0]], [goods[0], ['Alta Cedar', 0], ...goods.slice(1)]]) is(['# Our shop', '6 products', ...joined(list, form), 'Oslo Moss', 'Help'], 'Birch Ember')
  // Names in bold letters are told from a line of plain words above the list, wherever they stand on the card.
  for (const [over, under] of [[['Slate Cedar'], ['Help']], [['Free delivery'], ['Ember Moss', 'Help']], [['Slate Cedar'], ['Ember Moss', 'Help']]]) for (const form of [(n, p, i) => [`![](/${i}.jpg)`, `Room for ${1 + (i % 4)} people`, `$${p}.00`, `**${n}**`], (n, p, i) => [`![](/${i}.jpg)`, `**${n}**`, `$${p}.00`], (n, p) => [`**${n}**`, `$${p}.00`]]) is(['# Our shop', ...over, ...goods.flatMap(([n, p], i) => form(n, p, i)), ...under], 'Birch Ember')
  // Plain names right above the pictures: the card begins with the one or with the other, and only what stands around the list can tell which.
  const shown = (over, under) => ranked(['# Our shop', ...over, ...goods.flatMap(([n, p], i) => [`![](/${i}.jpg)`, `$${p}.00`, n]), ...under], ask)
  assert.match(top(shown([], ['[Next page](/tents?page=2)']), /^- price[^,]*, lowest/), /\$37\.00: Birch Ember/); assert.match(shown(['Slate Cedar'], ['Ember Moss', 'Help']), /^Checked by the app: these rows do not tell which name belongs to which of the numbers/)
})
test('The entries of a fetched list keep their own name, day and price, and none of them is lost', () => {
  const entry = (...lines) => lines.flatMap((l, i) => [(i ? '    ' : '-   ') + l, '    ']), pictured = GOODS.flatMap(([n, , c, p]) => entry(`[![${n}](https://halden.example/${c}.jpg)`, `## ${n}`, `$${p}.00](https://halden.example/tents/${c}) [Add to cart](?add=${p})`))
  // The numbers of the pages and the cart are lists of their own.
  const shop = ['-   [Home](/)', '-   [$0.00 0 items](/cart "Your cart")', '', '# Tents', '', '-   1', '-   [2](/tents/2)', '-   [3](/tents/3)', '-   [4](/tents/4)', '-   [→](/tents/2)', '', ...pictured, '', 'Help']
  assert.match(ranked(shop, 'which tent is the cheapest?'), /^Sorted by the app over 6 rows[^\n]*\n1\. \$19\.00: Bodo 3, [^]*\n6\. \$230\.00: Moss 1, /)
  // A day in the name is not that of the entry.
  const news = ['# News', '', ...[['Oslo meetup on 24 January 2031', '2030-12-03'], ['Kite 2.1 is out', '2030-12-05'], ['A winter in Narvik', '2030-12-09'], ['Tents for March 2031', '2030-12-01'], ['What Yara learned', '2030-12-07']].flatMap(([n, d]) => entry(`## [${n}](/${d})`, `by Orin, ${d}`))]
  assert.match(ranked(news, 'which one is the newest?'), /\n- date, earliest: 2030-12-01: \[Tents for March[^\n]*\n- date, latest: 2030-12-09: \[A winter in Narvik/)
  // Entries on one line under the letters of an index. Two of them share a letter.
  const index = ['# Index', '', ...[['A', 'Alta', 22], ['B', 'Bodo', 6], ['F', 'Fjord', 31], ['M', 'Moss', 9], ['N', 'Narvik', 14], ['O', 'Oslo', 5], ['', 'Orin', 49], ['S', 'Slate', 18], ['V', 'Vela', 12], ['Y', 'Yara', 27]].flatMap(([l, n, k]) => [...(l ? [`### ${l}`, ''] : []), `-   [${n}](/${n}) (${k} pages)`, '', ''])]
  assert.match(ranked(index, 'which one has the most pages?'), /\n- pages?, highest: 49 pages: [^\n]*Orin/)
  // "Tested with 7.2" is no rating.
  const plugins = ['# Plugins', '', ...GOODS.flatMap(([n, , c], i) => entry(`### [${n}](/${n[0]})`, `(${c} total ratings)`, 'It keeps the garden tidy', `Halden, tested with 7.${i % 2}`))]
  assert.match(ranked(plugins, 'which plugin has the best rating?'), /^Checked by the app: these rows only say how many ratings there are, and not how good they are\./); assert.match(ranked(plugins, 'which plugin has the most ratings?'), /highest: 9,031 ratings: [^\n]*Bodo 3/)
  assert.match(totals(plugins, 'what is the average rating of these plugins?'), /^Checked by the app: these rows only say how many/)
})
test('What stands above, between and below the entries of a list is none of them, and a story keeps its own day', () => {
  const entry = (...lines) => lines.flatMap((l, i) => [(i ? '    ' : '-   ') + l, '    ']), url = 'https://halden.example/'
  // Every second one of these goods has other lines: only the marks tell where each one begins.
  const odd = GOODS.map(([n, r, c, p], i) => entry(...[i % 2 ? 'Sale' : '', i % 3 ? '' : 'Two poles and a bag', `## [${n}](${url}${i})`, `${r} out of 5 stars (${c})`, i % 2 ? '' : 'Room for 4 people', `$${p}.00`, i % 4 ? 'Add to cart' : ''].filter(Boolean))), pages = ['-   1', '-   [2](/tents/2)', '-   [→](/tents/2)', ''], note = ['-   New tents every week']
  for (const [over, between, under] of [[[], [], []], [[], note, []], [pages, [], []], [[], [], pages], [pages, note, []]]) for (const [ask, key, row] of [['which tent is the cheapest?', /^- price[^,]*, lowest/, '$19.00: [Bodo 3]'], ['which tent is the most expensive?', /^- price[^,]*, highest/, '$230.00: [Moss 1]'], ['which tent has the best rating?', /^- star, highest/, '4.41 stars: [Oslo 3]']]) {
    const text = ranked(['# Tents', '', ...over, ...odd.slice(0, 3).flat(), ...between, ...odd.slice(3).flat(), '', ...under, 'Help'], ask); assert(top(text, key).includes(row), `${over.length} ${between.length} ${under.length} ${ask}\n${text}`); assert.doesNotMatch(text, /Help/)
  }
  // The last one is sold out, and what stands below the list has a price.
  const gift = ['# Tents', '', ...odd.slice(0, 5).flat(), ...entry(`## [Birch 4](${url}5)`, '4.21 out of 5 stars (640)', 'Sold out'), 'Gift cards from $5.00', 'Help']; assert.match(top(ranked(gift, 'which tent is the cheapest?'), /^- price[^,]*, lowest/), /\$19\.00: \[Bodo 3\]/); counts(gift, 'which tents cost under $50?', 2)
  // What is told of a story, and what its picture shows, can name another day, or none.
  const news = [['The harbor opens again', 2, 14, 'A boat on 6 January 2026', 'On 24 January we meet there'], ['Kite 2.1 is out', 5, 88, 'A kite over the beach', 'The first one came in May 2019.'], ['A winter in Narvik', 9, 3, 'Snow on 3 March 2027', 'It began on 2 November'], ['Tents for the summer', 1, 41, 'Two tents', 'They are light and dry.'], ['What Yara learned', 7, 27, 'Yara on 3 May 2029', 'She went to sea in June 2028.'], ['Slate on every roof', 4, 60, 'A roof', 'The old one is from 1950.']]
  const forms = [(t, d, k, p, x) => [`## [${t}](/${k})`, x, `by Orin, 2030-12-0${d}`, `${k} comments`], (t, d, k, p, x) => [`[![${p}](${url}${k}.jpg)](/${k})`, `### [${t}](/${k})`, x, `${d} December 2030`], (t, d, k, p, x) => [`${d} December 2030`, `### [${t}](/${k})`, `[![${p}](${url}${k}.jpg)](/${k})`, x]]
  forms.forEach((form, i) => { for (const own of [(l) => entry(...l), (l) => l]) for (const [ask, key, title] of [['which story is the newest?', /^- date, latest/, 'A winter in Narvik'], ['which story is the oldest?', /^- date, earliest/, 'Tents for the summer'], ...(i ? [] : [['which story has the most comments?', /^- comment, highest/, 'Kite 2.1 is out']])]) { const text = ranked(['# News', '', ...news.flatMap((x) => own(form(...x))), '', 'Help'], ask); assert(top(text, key).includes(title), `${i} ${ask}\n${text}`) } })
  // The third story has no day, and stands right above the next one.
  const [, , bare] = news, short = ['# News', ...news.flatMap(([t, d, k, , x]) => [`### [${t}](/${k})`, ...(t === bare[0] ? [] : [`${d} December 2030`, x])]), 'Help']; for (const [ask, title] of [['which story is the newest?', 'What Yara learned'], ['which story is the oldest?', 'Tents for the summer']]) assert.match(ranked(short, ask), new RegExp(`over 5 rows[^]*\\n1\\. \\d December 2030: \\[${title}\\]`))
  // The middle of a long page is left out. A half card in front of the gap and one behind it are not one card.
  const cut = (from, to) => { const l = news.flatMap(([t, , k, , x]) => [`### [${t}](/${k})`, x, `${k} comments`, 'Read more']); return ['# News', ...l.slice(0, from), '[...]', ...l.slice(to), 'Help'] }
  for (const [from, to, fewest] of [[10, 15, 14], [11, 15, 3], [11, 13, 3], [10, 13, 14], [9, 14, 14]]) { const text = ranked(cut(from, to), 'which story has the fewest comments?'), row = top(text, /^- comment, lowest/); assert(row.includes(news.find((x) => x[2] === fewest)[0]) && !text.split('\n').some((l) => news.filter(([t]) => l.includes(t)).length > 1), `${from} ${to}\n${text}`) }
})
test('A limit for ratings, and the number of ratings, are never taken from another column', () => {
  const kits = T('Plugin | Downloads | Updated', 'Kite | 1,204 | 3 Mar 2031', 'Moss | 318 | 9 Mar 2031', 'Birch | 9,031 | 1 Mar 2031', 'Slate | 77 | 5 Mar 2031', 'Fern | 640 | 7 Mar 2031'); silent(kits, 'which plugins have a rating over 4?', 'which plugins have more than 100 reviews?'); silent(T('Tent | Cost per review', ...GOODS.map(([n, , , p]) => `${n} | $${p}`)), 'which tents have more than 20 reviews?')
  const tents = cards(...GOODS.map(([n, , , p]) => [n, `$${p}`, 'Reviewed by Yara'])); assert.equal(totals(tents[0], 'how many reviews are there in total?', [], tents[1]), '')
  // Votes are counted, but "rated over 4" does not count them.
  const [posts, at] = cards(...GOODS.map(([n], i) => [`Notes about ${n}`, `${[212, 31, 128, 7, 90, 455][i]} votes`, 'by Yara'])); assert.match(within(posts, 'which posts have votes over 50?', [], at), /^Counted by the app: 4 of 6 rows /); assert.match(within(posts, 'which posts are rated over 50?', [], at), /^Counted by the app: 4 of 6 rows /); for (const ask of ['which posts are rated over 4?', 'which posts have a score over 100?']) assert.equal(within(posts, ask, [], at), '', ask)
  // Without a head, a column that nobody names may be the one, and what it says about light tents is left open.
  finds(T(...GOODS.map(([n, r, , p]) => `${n} | ${r} | $${p}`)), 'which tents have a rating over 4.2?', 3); names(T('Tent | Users | Votes | Price', ...GOODS.map(([n, r, c, p]) => `${n} | ${r} avg | ${c} | $${p}`)), 'which tent has the best rating?', 'Users, highest', 'Oslo 3')
  const [rated] = shelf(RATED.Rating); finds(rated, 'which light tents have a rating over 4.2?', 3); finds(rated, 'which tents with good reviews cost under $100?', 4)
  const [page, cut] = shelf(RATED.behind); counts(page, 'which tents have reviews over 500?', 4, cut)
})
test('Of two or three limits each goes to its own column, in whichever order they stand', () => {
  const tents = GOODS.map(([n, r, c, p], i) => ({ n, r: +r, c: +c.replace(',', ''), p, w: [1800, 2650, 900, 3100, 1450, 2200][i], h: [60, 120, 45, 300, 90, 150][i] }))
  const pages = { r: [T('Tent | Rating | Reviews | Price | Weight | Capacity', ...tents.map((x) => `${x.n} | ${x.r} | ${x.c.toLocaleString('en')} | $${x.p} | ${x.w} g | ${x.h}`)), []], s: [T('Tent | Capacity | Weight | Price | Votes | Score', ...tents.map((x) => `${x.n} | ${x.h} | ${x.w} g | $${x.p} | ${x.c} | ${Math.round(x.r * 20)}`)), []], cards: cards(...tents.map((x) => [x.n, `$${x.p}`, `${x.r} out of 5 stars (${x.c.toLocaleString('en')})`, `${x.w} g`])) }
  // What stands behind "tents with" and behind "tents that", and the tents that it leaves.
  const limits = {
    r: [['a rating over 4.1', 'are rated above 4.1', (x) => x.r > 4.1], ['a 4.2+ rating', 'have at least 4.2 stars', (x) => x.r >= 4.2], ['an average rating of 4.12 or more', 'are rated 4.12 or higher', (x) => x.r >= 4.12]],
    s: [['a score over 82', 'are rated above 82', (x) => Math.round(x.r * 20) > 82], ['a rating of at least 84', 'have a score of at least 84', (x) => Math.round(x.r * 20) >= 84]],
    c: [['more than 500 reviews', 'have over 500 user reviews', (x) => x.c > 500], ['a review count over 100', 'are rated by more than 100 people', (x) => x.c > 100], ['fewer than 1,000 ratings', 'have fewer than 1,000 ratings', (x) => x.c < 1000]],
    p: [['a price under $100', 'cost less than $100', (x) => x.p < 100], ['a price of at least $75', 'cost $75 or more', (x) => x.p >= 75]], w: [['a weight under 2000 g', 'weigh less than 2 kg', (x) => x.w < 2000], ['a weight over 1500 g', 'weigh more than 1500 g', (x) => x.w > 1500]],
    h: [['a capacity over 90', 'have a capacity over 90', (x) => x.h > 90], ['a capacity of at least 60', 'have a capacity of at least 60', (x) => x.h >= 60]],
  }
  const right = ([page, at], ask, rows) => { const text = within(page, ask, [], at), said = GOODS.map((g) => g[0]).filter((n) => new RegExp(`(?:: |; )${n}(?:,| \\()`).test(text)); assert.match(text, /^C(?:ounted|hecked) by the app: (?:the number is \d|\d of 6 rows|no row)/, `${ask}\n${text}`); assert.deepEqual(said, rows, `${ask}\n${text}`) }
  for (const [kind, page] of Object.entries(pages)) for (const one of kind === 'cards' ? 'rcpw' : `${kind}cpwh`) for (const two of kind === 'cards' ? 'rcpw' : `${kind}cpwh`) for (const [a, x, isA] of limits[one]) for (const [b, y, isB] of limits[two]) if (one !== two) {
    const rows = tents.filter((t) => isA(t) && isB(t)).map((t) => t.n)
    for (const ask of [`show me tents with ${a} and ${b}`, `which tents ${x} and ${y}?`, `which tents with ${a} ${y}?`]) right(page, ask, rows)
  }
  for (const [ask, ...rows] of [
    ['which tents with a rating over 4.1 cost under $100 and weigh less than 2000 g?', 'Fjord 2'], ['which tents have more than 500 reviews, a price under $100 and a capacity of at least 60?', 'Fjord 2', 'Birch 4'],
    // Two for one column, and one that leaves a single tent or none for the next.
    ['which tents have a rating over 4.1 and under 4.3?', 'Fjord 2', 'Birch 4'], ['which tents cost over $40 but less than $80?', 'Fjord 2', 'Alta 2'], ['which tents cost over $200 and have a rating over 4?', 'Moss 1'], ['which tents cost under $10 and weigh less than 2 kg?'], ['which tents cost under $10 and have a rating over 4?'],
  ]) right(pages.r, ask, rows)
  // Each has the number that its own limit is about.
  assert.match(within(pages.r[0], 'which tents have a rating over 4.1 and more than 1,000 reviews?'), /2 have Rating over 4\.1 and Reviews over 1,000 reviews: Fjord 2 \(Reviews = 1,204\); Moss 1 \(Reviews = 2,560\)/)
})
test('The word and the unit beside a limit tell its column, also in lists that are no shop', () => {
  const phones = T('Phone | Score | Battery | Price', 'Fjord 2 | 84 | 40 h | $480', 'Oslo 3 | 91 | 28 h | $910', 'Bodo 3 | 77 | 52 h | $260', 'Alta 2 | 88 | 33 h | $640', 'Moss 1 | 69 | 19 h | $150')
  const players = T('Player | Rating | Games', 'Yara | 1901 | 310', 'Orin | 2041 | 88', 'Pell | 1612 | 1,240', 'Suri | 1985 | 45', 'Vela | 2210 | 660'), young = T('Player | Rating', 'Yara | 1933', 'Orin | 2041', 'Pell | 1987', 'Suri | 1955', 'Vela | 2012')
  const plans = T('Plan | Monthly price | Yearly price | User rating | Users', 'Solo | $9 | $90 | 4.4 | 1', 'Crew | $19 | $210 | 3.9 | 25', 'Studio | $49 | $430 | 4.7 | 10', 'Trial | $12 | $80 | 4.1 | 3')
  const teams = T('Team | Wins | Losses | Goals', 'Harbor | 9 | 4 | 41', 'Quay | 12 | 2 | 33', 'Mill | 5 | 9 | 28', 'Fern | 8 | 6 | 47'), rooms = T('Room | Nights | Price per night | Guests', 'Loft | 3 | $80 | 2', 'Attic | 2 | $45 | 4', 'Cabin | 7 | $130 | 6', 'Barn | 4 | $95 | 8')
  const parcels = T('Parcel | Ordered | Delivered', 'Rope | 2 Mar 2031 | 9 Mar 2031', 'Lamp | 4 Mar 2031 | 6 Mar 2031', 'Mat | 8 Mar 2031 | 12 Mar 2031', 'Stove | 1 Mar 2031 | 3 Mar 2031')
  for (const [page, ask, n, ...rows] of [
    [phones, 'which phones have a score over 80 and a battery over 30 h?', 2, 'Fjord 2', 'Alta 2'], [phones, 'which phones have a score over 80 and under 90?', 2, 'Fjord 2', 'Alta 2'], [phones, 'which phones last more than 30 hours and cost under $500?', 2, 'Fjord 2', 'Bodo 3'],
    [players, 'which players have a rating over 2000?', 2, 'Orin', 'Vela'], [players, 'which players have a rating over 1900 and more than 100 games?', 2, 'Yara', 'Vela'], [players, 'which players have a rating over 2200 and more than 100 games?', 1, 'Vela'], [players, 'which players have a rating under 1700 and fewer than 100 games?', 0],
    [plans, 'which plans have a monthly price under $20 and a yearly price over $85?', 2, 'Solo', 'Crew'], [plans, 'which plans have a user rating over 4 and more than 2 users?', 2, 'Studio', 'Trial'],
    [teams, 'which teams scored over 35 goals and have more than 8 wins?', 1, 'Harbor'], [teams, 'which teams have more than 7 wins and fewer than 5 losses?', 2, 'Harbor', 'Quay'], [rooms, 'which rooms have more than 2 nights?', 3, 'Loft', 'Cabin', 'Barn'], [rooms, 'which rooms have a price under $100 and more than 3 guests?', 2, 'Attic', 'Barn'],
    [parcels, 'which parcels were ordered before March 5, 2031 and delivered after March 5, 2031?', 2, 'Rope', 'Lamp'],
  ]) { counts(page, ask, n); assert.deepEqual(page.slice(1).map((l) => l.split(' |')[0]).filter((x) => new RegExp(`(?:: |; )${x} \\(`).test(within(page, ask))), rows, `${ask}\n${within(page, ask)}`) }
  // Ratings that look like years are none.
  names(players, 'who has the best rating?', 'Rating, highest', 'Vela'); names(young, 'who has the best rating?', 'Rating, highest', 'Orin'); assert.match(totals(young, 'what is the average rating of these players?'), /average 1,?985\.6/)
})
test('"3.1K" and "2 million" are thousands and millions, and a "4 star hotel" is one of a kind', () => {
  const all = ['1.2K', '3.1K', '9.4K', '7.7K', '2.5K', '6.4K'], some = ['1.2K', '318', '9.4K', '77', '2.5K', '640'], large = ['1.2M', '3.1M', '9.4M', '7.7M', '2.5M', '6.4M'], both = ['120K', '3.1M', '940K', '7.7M', '25K', '6.4M']
  for (const word of ['reviews', 'followers', 'stars']) for (const l of [all, some, large, both, all.map((x) => x.toLowerCase())]) {
    const full = l.map((x) => parseFloat(x) * ({ k: 1e3, m: 1e6 }[x.at(-1).toLowerCase()] || 1))
    for (const [page, at] of [[T(`Thing | ${word} | Price`, ...GOODS.map(([n, , , p], i) => `${n} | ${l[i]} | $${p}`)), []], cards(...GOODS.map(([n], i) => [n, `${l[i]} ${word}`, 'by Yara']))])
      for (const [said, limit] of [['more than 3,000', 3e3], ['over 3K', 3e3], ['more than 3 million', 3e6], ['over 3000000', 3e6]]) counts(page, `which ones have ${said} ${word}?`, full.filter((x) => x > limit).length, at)
  }
  // Metres are none, and beside "3.1K" nobody can tell what "over 5" means.
  const hills = T('Hill | Height', ...GOODS.map(([n], i) => `${n} | ${[5, 8, 3, 12, 9, 4][i]} m`)), views = T('Film | Views', ...GOODS.map(([n], i) => `${n} | ${all[i]}`)); counts(hills, 'which hills are higher than 6 m?', 3); counts(hills, 'which hills have a height over 4000 m?', 0); counts(views, 'which films have views over 3000?', 4); assert.equal(within(views, 'which films have views over 5?'), '')
  const kind = [4, 5, 3, 4, 3, 5], score = (r) => `${(r * 2).toFixed(1)}/10`
  for (const [page, at] of [cards(...GOODS.map(([n, r, c, p], i) => [n, `${kind[i]} star hotel`, `${score(r)} (${c} reviews)`, `$${p}`])), cards(...GOODS.map(([n, , , p], i) => [n, `${kind[i]}-star hotel`, `$${p}`]))]) {
    counts(page, 'which hotels have at least 4 stars?', 4, at); counts(page, 'which hotels have more than 3 stars and cost under $80?', 2, at); assert.match(ranked(page, 'which hotel has the most stars?', [], at), /\n- star hotel, highest: 5 star: Oslo 3, [^\n]*; 5 star: Birch 4, /)
    assert.match(ranked(page, 'which hotel has the best rating?', [], at), page.some((l) => /reviews/.test(l)) ? /\n- rating, highest: 8\.8: Oslo 3, / : /\n- star hotel, highest: 5 star: Oslo 3, /)
  }
  const [inns, at] = cards(...GOODS.map(([n, r, c, p], i) => [n, `${kind[i]} star hotel`, `${r} stars (${c})`, `$${p}`])); counts(inns, 'which hotels have a rating over 4.2?', 3, at); best([inns, at], 'which hotel has the best rating?', '\n- star, highest: 4.41 stars: Oslo 3, ')
})
test('The energy rating of a fridge, the age rating of a film and a credit score are not what guests say', () => {
  const fridges = (head, say) => T(`Fridge | ${head} | Rating | Price`, ...GOODS.map(([n, r, , p], i) => `${n} | ${say(i)} | ${r} | $${p}`)), letter = (i) => 'BDACBE'[i], figure = (i) => [7.2, 6.1, 9.3, 8.8, 5.4, 6.9][i]
  const wants = ['which fridge has the best energy rating?', 'which fridges have an energy rating over 4?', 'what is the average energy rating of these fridges?', 'which fridge has the best energy rating and at least 4 stars?']
  // As a letter the app can neither compare nor add it, and it takes no other column for it.
  const inCards = (line) => cards(...GOODS.map(([n, r, c, p], i) => [n, line(i), `${r} stars (${c})`, `$${p}`]))
  for (const [page, at] of [[fridges('Energy rating', letter), []], [fridges('Energy', letter), []], inCards((i) => `Energy rating: ${letter(i)}`), inCards((i) => `Energy ${letter(i)}`)]) {
    for (const ask of wants) assert.equal([within, totals, ranked].map((f) => f(page, ask, [], at)).join(''), '', ask)
    assert.match(ranked(page, 'which fridge has the best rating?', [], at), /(?:highest: |\n1\. )4\.41(?: stars)?: Oslo 3/); assert.match(within(page, 'which fridges have a rating over 4.2?', [], at), /^Counted by the app: (?:the number is )?3/)
  }
  const [numbers, films, people] = [fridges('Energy rating', figure), T('Film | Age | Rating', ...GOODS.map(([n, r], i) => `${n} | ${[12, 16, 6, 0, 18, 12][i]} | ${(r * 2).toFixed(1)}`)), T('Applicant | Score | Income', ...GOODS.map(([n], i) => `${n} | ${[712, 640, 805, 590, 733, 688][i]} | $${[40, 57, 74, 41, 58, 75][i]},000`))]
  names(numbers, wants[0], 'Energy rating, highest', 'Bodo 3'); counts(numbers, wants[1].replace('4', '7'), 3); names(numbers, 'which fridge has the best rating?', 'Rating, highest', 'Oslo 3'); counts(numbers, 'which fridges have a rating over 4.2?', 3)
  names(films, 'which film has the lowest age rating?', 'Age, lowest', 'Alta 2'); counts(films, 'which films have an age rating over 12?', 2); counts(films, 'which films have a rating over 8.2?', 3); finds(people, 'which applicants have a credit score over 700?', 3)
})
test('"4.2+" says how good, and "at least 5 reviews" how many', () => {
  for (const form of ['stars', 'behind', 'Rating']) { const [page, at] = shelf(RATED[form]); for (const [ask, n] of [
    ['which tents have a 4.2+ rating?', 3], ['which tents have 4+ stars?', 5], ['which tents have 4+ ratings?', 5], ['which tents have at least 5 reviews?', 6], ['which tents have reviews over 500?', 4], ['which tents have 500+ ratings?', 4], ['which tents have a review count over 90?', 5], ['which tents have an average rating above 4.2?', 3],
    ['which tents are rated by more than 90 people?', 5], ['which tents did more than 90 people review?', 5], ['which tents have ratings from over 90 buyers?', 5], ['which tents have over 4.2 stars from more than 600 people?', 2],
  ]) assert.match(within(page, ask, [], at), new RegExp(`^Counted by the app: (?:the number is ${n}\\.|${n} of 6 rows)`), `${form}: ${ask}\n${within(page, ask, [], at)}`) }
})
test('"94% positive" says how good something is, and where a list ranks or grades its rows, the app does not say that nothing tells the best one', () => {
  const share = [94, 71, 88, 97, 62, 90], game = (f) => cards(...GOODS.map(([n, , c, p], i) => [n, ...f(share[i], c, i), `$${p}`])), table = (head, f) => [T(`Game | ${head} | Price`, ...GOODS.map(([n, , c, p], i) => `${n} | ${f(share[i], c, i)} | $${p}`)), []]
  for (const [page, at] of [game((s, c) => [`${s}% positive`, `${c} reviews`]), game((s, c) => [`${s}% of the ${c} user reviews for this game are positive`]), game((s, c) => [`${s}% recommended`, `${c} reviews`]), table('Positive | Reviews', (s, c) => `${s}% | ${c}`), table('Positive reviews | Reviews', (s, c) => `${s}% | ${c}`)]) {
    for (const [ask, value, name] of [['which game has the best reviews?', 97, 'Alta 2'], ['which game has the most positive reviews?', 97, 'Alta 2'], ['which game is the best rated?', 97, 'Alta 2'], ['which game has the worst reviews?', 62, 'Moss 1']]) { const text = ranked(page, ask, [], at); assert.match(text, new RegExp(`(?:lowest: |highest: |\\n1\\. (?:Positive )?)${value} ?%: ${name}`), `${ask}\n${text}`) }
    for (const [ask, n] of [['which games have over 90% positive reviews?', 2], ['which games have at least 90 percent positive reviews?', 3], ['which games have at least 90% positive reviews and more than 1,000 reviews?', 1], ['which games have over 85% positive reviews and cost under $50?', 2], ['which games have more than 1,000 reviews?', 3]]) assert.match(within(page, ask, [], at), new RegExp(`^Counted by the app: (?:the number is ${n}\\.|${n} of 6 rows)`), `${ask}\n${within(page, ask, [], at)}`)
  }
  const words = ['Very Positive', 'Mostly Positive', 'Very Positive', 'Positive', 'Mixed', 'Overwhelmingly Positive'], best = ['Best overall', 'Best budget', 'Best for families', 'Runner-up', 'Upgrade pick', 'Best small one'], asks = ['which game has the best reviews?', 'which game is the best rated?', 'which games are rated over 4?']
  for (const [page, at] of [game((_s, c, i) => [words[i], `${c} user reviews`]), table('Reviews | Number of reviews', (_s, c, i) => `${words[i]} | ${c}`), table('Rank', (_s, _c, i) => i + 1), table('#', (_s, _c, i) => i + 1), table('Grade', (_s, _c, i) => 'ABACBA'[i]), game((_s, _c, i) => ['#' + (i + 1)]), game((_s, _c, i) => [best[i]]), cards(...GOODS.map(([n, , , p], i) => [`${i + 1}. ${n}`, `$${p}`]))]) for (const ask of asks) assert.equal([within, ranked].map((f) => f(page, ask, [], at)).join(''), '', `${ask}\n${page.slice(0, 4).join('\n')}`)
  // "20% off" is what somebody saves.
  const [off, at] = game((s, c) => [`${100 - s}% off`, `${c} reviews`]); for (const ask of asks) assert.match([within, ranked].map((f) => f(off, ask, [], at)).join(''), /^Checked by the app: these rows only say how many ratings there are/, ask)
})
test('Rows without a rating, or without the number of ratings, are not compared by the other one', () => {
  const NO = 'So say in the answer that this cannot be told from them.', good = `Checked by the app: these rows only say how many ratings there are, and not how good they are. ${NO}`, many = `Checked by the app: these rows only say how good the ratings are, and not how many there are. ${NO}`, none = `Checked by the app: these rows say nothing about ratings. ${NO}`
  const says = ([page, at], ask, what) => assert.deepEqual([...new Set([within, totals, ranked].map((f) => f(page, ask, [], at)).filter(Boolean))], what ? [what] : [], ask)
  const only = shelf((n, _r, c, p) => [n, `$${p}`, `${c} reviews`]), stars = shelf((n, r, _c, p) => [n, `$${p}`, `${r} stars`]), bare = shelf((n, _r, _c, p) => [n, `$${p}`, 'In stock'])
  for (const ask of ['which tent has the best rating?', 'what is the best rated tent under $100?', 'which tents have a rating over 4.2?', 'which tents have at least 4 stars and cost under $100?', 'what is the average rating of these tents?']) { says(only, ask, good); if (!/average/.test(ask)) says(bare, ask, none) }
  for (const ask of ['which tent has the most ratings?', 'which tents have more than 1,000 reviews?']) { says(stars, ask, many); says([T('Tent | Rating | Price', ...GOODS.map(([n, r, , p]) => `${n} | ${r} | $${p}`)), []], ask.replace('reviews', 'ratings'), many) }
  // "4.12 rating" says how good something is. One number of ratings among six rows does not tell who has the most, and the price is no answer to that. A column without a name may be the rating.
  says([GOODS.map(([n, r, , p]) => `- ${n}, ${r} rating, $${p}`), []], 'which tent has the most ratings?', many); says([GOODS.map(([n, r, c, p], i) => `- ${n}, ${r} stars${i ? '' : ` (${c})`}, $${p}`), []], 'which tent has the most ratings?', '')
  assert.match(ranked(T(...GOODS.map(([n, r, c, p]) => `${n} | ${r} | ${c} | $${p}`)), 'which tent has the best rating?'), /\nBy column 2, highest first:\n1\. 4\.41: Oslo 3 /); says([T('Tent | Rating | Price', ...GOODS.map(([n, r, , p]) => `${n} | ${r} stars, ${Math.round(r * 20)} points | $${p}`)), []], 'which tent has the best rating?', '')
  // A list of stories may show its votes in a way that is not read.
  silent(T('Story | Added', ...GOODS.map(([n], i) => `Notes about ${n} | ${3 + i} Mar 2031`)), 'which story has the best rating?', 'which stories have a rating over 4?')
  // The one thing that the page is about has its rating above such a list.
  for (const ask of ['does this tent have a rating over 4?', 'is the rating over 4.5?', 'does it have more than 1,000 reviews?', 'what is the average rating of this tent?', 'how many reviews does this one have in total?']) for (const page of [stars, bare]) if (!/reviews/.test(ask) || page === bare) assert.doesNotMatch([within, totals, ranked].map((f) => f(page[0], ask, [], page[1])).join(''), /cannot be told|price/, ask)
  // A bare number may be the rating, votes for a story stand in front of it, and on a fridge a letter is its rating.
  assert.doesNotMatch(ranked(T('Tent | Critics | Reviews', ...GOODS.map(([n, r, c]) => `${n} | ${Math.round(r * 20)}% | ${c}`)), 'which tent has the best rating?'), /cannot be told/)
  says(cards(...GOODS.map(([n], i) => [`${60 - i * 7}[${i}]`, `Notes about ${n}`, 'by Yara'])), 'which story has the most votes?', '')
  says(shelf((n, _r, _c, p) => [n, `$${p}`, 'Energy A++']), 'which fridge has the best energy rating?', '')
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
test('One thing on a list is unlike the others: a cart above the goods, one that is sold out, a name like a button', () => {
  const goods = [['Yara', '$18.40', 4.4], ['Orin', '$12.90', 3.9], ['Pell', '$31.50', 4.9], ['Suri', '$9.60', 3.1], ['Vela', '$14.20', 4.2], ['Moss', '$7.30', 2.8], ['Birch', '$22.80', 4.6], ['Slate', '$16.50', 3.6]], link = (n) => `[${n}](/x/${n.toLowerCase()})`
  const cheap = ['which one is the cheapest?', /^- price, lowest/, 'Moss'], best = ['which one has the best rating?', /^- star, highest/, 'Pell'], under = ['which ones cost under $10?', /^Counted/, 'Suri,Moss']
  const is = (form, [ask, key, want], over = [], below = [], top = []) => {
    const page = [...top, '# Kitchen', ...over, ...goods.flatMap(([n, price, r], i) => form(n, price, `${r} stars`, i)), ...below, 'Help'].flatMap((l) => [l, '']), text = /^which ones/.test(ask) ? within(page, ask) : ranked(page, ask), row = text.split('\n').find((l) => key.test(l)) || ''
    assert.equal(goods.map(([n]) => n).filter((n) => row.includes(n)).join(), want, `${page.filter(Boolean).join('\n')}\n${ask}\n${text}`)
    return row
  }
  // The amount in the cart is the price of nothing, whether it stands in the head of the page or right above the goods.
  for (const form of [(n, price, r) => [`### ${n}`, r, price], (n, price, r) => [n, `Price: ${price}`, r], (n, price) => [link(n), price, 'Add to cart'], (n, price) => [price, `### ${n}`], (n, price, r) => [price, r, n]]) {
    is(form, cheap, [], [], ['Menu', 'Cart', '$0.00']); is(form, cheap, [], [], ['$0.00', '0 items']); is(form, cheap, ['Cart', '$0.00'])
    for (const ask of form.length > 2 ? [cheap, best] : [cheap]) for (const sum of [['Your cart', '$23.10', 'Checkout'], ['Subtotal', '$4.10', 'View cart']]) { is(form, ask, sum); is(form, ask, [], sum) }
    is(form, cheap, [], [], ['Kitchen', '[Home](/) [Shop](/all)', 'Your cart', '$0.00', '[Checkout](/checkout)']); is(form, cheap, [], [], ['-   [$0.00 0 items](/cart/ "View your shopping cart")'])
  }
  // Three goods are no list, with a cart above them or not. "(0)" on each card says that nobody has rated it yet.
  for (const top of [[], ['Cart', '$0.00'], ['Your cart', '$23.10', 'Checkout']]) assert(!/\$(?:0\.00|23\.10)|do not tell/.test(ranked([...top, '# Kitchen', ...goods.slice(0, 3).flatMap(([n, price]) => [`### ${n}`, price]), 'Help'], cheap[0])))
  for (const none of ['(0)', '0', 'Checkout']) { is((n, price) => [`### ${n}`, none, price], cheap); is((n, price) => [link(n), price, none], cheap) }
  // But "Basket" can be the name of a good, and a plan can be free.
  assert.match(ranked(['# Bags', 'Tote', '$18.40', 'Basket', '$9.60', 'Shopping bag', '$31.50', 'Pouch', '$12.90', 'Help'], 'which one is the cheapest?'), /lowest: \$9\.60: Basket/)
  assert.match(ranked(['# Plans', '### Free', '$0', '### Pro', '$12', '### Team', '$25', '### Scale', '$60', 'Help'], 'which one is the cheapest?'), /lowest: \$0: Free/)
  // Sold out, in front of a link, twice on one card, and on three of the four goods of the first list.
  is((n, price, r, i) => (i === 7 ? [`Sold out ${link(n)}`, r] : [link(n), r, price]), best)
  is((n, price, r, i) => (i === 7 ? [n, 'Sold out', 'Add to list', 'Sold out'] : [n, price, 'Add to list', price]), cheap)
  is((n, price, r, i) => [n, r, ...(i === 2 || i === 5 ? ['Sold out', 'Sold out'] : [price])], [...cheap.slice(0, 2), 'Suri'])
  is((n, price, r, i) => [...(i ? i === 4 ? ['## Mains'] : [] : ['## Starters']), `-   ### ${n}`, `    ${i < 3 ? 'Sold out' : price}`], under)
  // Names that begin like a button, one that is no link, a word that sticks to a picture, and the same rating twice in the same words.
  is((n, price, r, i) => [`${['Extra Virgin ', 'Extra Strong ', 'Free Range ', 'See ', '', 'More ', '', ''][i]}${n}`, r, price], cheap)
  is((n, price, r, i) => [i === 3 ? `${n} from ${price}` : `${link(n)} ${price}`], under)
  assert.match(is((n, price, r, i) => [`${i % 2 ? 'New' : 'Sale'}![${n} lamp](/p.gif)`, price], cheap), /New Moss lamp/)
  is((n, price, r, i) => [n, r, ...(i % 2 ? [] : [r]), price], best)
  // "Tickets from" stands on every card, and "Gift cards from" once.
  for (const foot of ['Gift cards from $5.00', 'Parking from $3.00 a day']) for (const at of [[[foot]], [[], [foot]]]) is((n, price, r) => [n, `Tickets from ${price}`, r], cheap, ...at)
  // The price stands above each name, and nothing is crossed out beside the first one: it is no price of the page, also with one in the footer.
  for (const old of ['~~$40.20~~ ', '']) is((n, price, r, i) => [`${i && old}${price}${i || old ? ' $1.40/oz' : ''}`.replace(/^0/, ''), `[![${n}](/p.gif)](/goods/${n.toLowerCase()})`, n, 'In stock'], cheap, [], ['Gift cards from $5.00'])
  // Several goods can have the same name: their cards begin with it. "Add to cart" on every card is no name for those without one.
  const lamp = (n) => ({ Yara: 'Trail Lamp', Pell: 'Trail Lamp', Vela: 'Trail Lamp', Orin: 'Camp Lamp', Birch: 'Camp Lamp' })[n] || n
  for (const name of [(n) => n, (n) => `### ${n}`, link, (n) => `**${n}**`]) for (const more of [[], ['In stock']]) is((n, price) => [name(lamp(n)), ...more, price, 'Add to cart'], cheap)
  assert.match(ranked(['# Kitchen', ...goods.flatMap(([n, price], i) => [...(i % 3 ? [`### ${n}`] : []), price, 'Add to cart']), 'Help'], cheap[0]), /do not tell which name/)
  // Some have no price and others no rating: no row holds two of them.
  for (const name of [(n) => n, (n) => `### ${n}`, link]) for (const [a, b, every] of [[2, 1, 4], [1, 0, 3], [3, 2, 5]]) {
    const text = ranked(['# Kitchen', '8 things', ...goods.flatMap(([n, price, r], i) => [name(n), ...(i % every === a ? [] : [price]), ...(i % every === b ? [] : [`${r} stars`])]), 'Help'].flatMap((l) => [l, '']), 'which one has the best rating?')
    for (const l of text.split('\n')) assert.ok(goods.filter(([n]) => l.replace(/, under ".*?"/, '').includes(n)).length < 2, text)
  }
})
test('Many shops write the currency or a few words beside each price, the old one is still told from the new one', () => {
  const goods = [['Yara', 18.4], ['Orin', 12.9], ['Pell', 31.5], ['Suri', 9.6], ['Vela', 14.2], ['Moss', 7.3], ['Birch', 22.8], ['Slate', 16.5]], usd = (n) => `$${n.toFixed(2)}`
  const answer = (form, ask) => ranked(['# Kitchen', ...goods.flatMap(([n, price], i) => [`### ${n}`, ...form(price, price + 30 - 3 * i), 'Add to cart']), 'Help'].flatMap((l) => [l, '']), ask)
  const right = (form, shown = usd) => {
    for (const [ask, want] of [['which one is the cheapest?', `lowest: ${shown(7.3)}: Moss`], ['which one is the most expensive?', `highest: ${shown(31.5)}: Pell`]]) {
      const text = answer(form, ask)
      assert.ok(text.includes(want) && !/do not tell/.test(text), text)
    }
  }
  // Two bare prices, each with its currency: the lower one counts. What is shown keeps a currency that is not the usual one.
  for (const [one, shown] of [[(n) => `${usd(n)} USD`], [(n) => `US ${usd(n)}`], [(n) => `USD ${usd(n)}`], [(n) => `US${usd(n)}`, (n) => `US${usd(n)}`], [(n) => `€${n.toFixed(2)} EUR`, (n) => `€${n.toFixed(2)}`]]) right((price, old) => [one(old), one(price)], shown)
  for (const one of [(n) => `${usd(n)} CAD`, (n) => `CA ${usd(n)}`]) { right((price, old) => [one(old), one(price)]); assert.ok(answer((price, old) => [one(old), one(price)], 'which one is the cheapest?').includes('Moss, $22.30 CAD, $7.30 CAD')) }
  assert.match(answer((price, old) => [`${usd(price)} CAD`, `€${old.toFixed(2)}`, `${usd(price / 10)} CAD/oz`], 'which one is the cheapest?'), /Moss, \$7\.30 CAD, €22\.30, \$0\.73 CAD\/oz/)
  // "CA" in a place is no currency, and neither is the "C" of a vitamin.
  assert.match(answer((price) => [`Los Angeles, CA ${usd(price)}`], 'which one is the cheapest?'), /Moss, Los Angeles, CA \$7\.30/)
  assert.doesNotMatch(ranked(['# Kitchen', 'Vitamin C $12.90', 'Vitamin D $9.60', 'Zinc $7.30', 'Iron $8.40', 'Magnesium $14.20', 'Help'], 'which one is the cheapest?'), /CAD/)
  for (const form of [(a, b) => [`Original price was: ${usd(b)}. Current price is: ${usd(a)}.`], (a, b) => [`Price reduced from ${usd(b)} to ${usd(a)}`], (a) => [`As low as ${usd(a)}`], (a, b) => [`Regular price ${usd(b)} USD`, `Regular price ~~${usd(b)} USD~~ Sale price ${usd(a)} USD`], (a, b) => [`Your price: ${usd(a)}`, `List price: ${usd(b)}`]]) right(form)
})
test('Long lists are compared at once', () => {
  const many = T('Item | Weight | Price', ...Array.from({ length: 3000 }, (_x, i) => `Item ${i + 1}b | ${(i * 37) % 900} g | $${10 + ((i * 7919) % 4000)}`)), from = Date.now()
  assert.match(ranked(many, 'which item is the cheapest?'), /over 3000 rows/); assert(Date.now() - from < 5000)
  // Cards of which some lack a part, with many names that differ in a number: "Yara Moss 12", "Yara Moss 48".
  const words = ['Yara', 'Orin', 'Pell', 'Suri', 'Vela', 'Moss', 'Birch', 'Slate', 'Quill', 'Ember', 'Tansy', 'Wren'], goods = Array.from({ length: 560 }, (_x, i) => [`${words[(i * 5) % 12]} ${words[(i * 7 + (i >> 4)) % 12]} ${i}`, ...(i % 7 === 3 ? [] : [`$${5 + ((i * 37) % 200)}.00`]), ...(i % 8 === 5 ? [] : [`${(3 + ((i * 11) % 17) / 10).toFixed(1)} out of 5 stars (${i + 1})`]), ...(i % 9 === 2 ? [] : [`${5 + ((i * 29) % 90)} min`])]).flat().flatMap((x) => [x, '']), then = Date.now()
  for (const ask of ['which one is the cheapest?', 'which one has the best rating?']) assert.match(ranked(goods, ask), /^(?:Compared|Sorted) by the app over (?:4|5)\d\d rows/); assert(Date.now() - then < 9000)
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
test('A heading between the cards picks those below it only where it tells them apart from the others', () => {
  const goods = [['Birch', 90], ['Moss', 45], ['Slate', 70], ['Fjord', 12], ['Vela', 130], ['Suri', 60], ['Pell', 35], ['Orin', 82], ['Yara', 51], ['Alta', 110], ['Bodo', 99], ['Narvik', 61]], guide = '### How to find the right family tent'
  for (const [rows, heads, ...asks] of [
    // A tile between the goods, and a section below goods that stand under no heading.
    [12, { 0: '# Tents', 6: '### Read more about tents' }, 'which tent is the cheapest?'], [12, { 6: '### Read more about tents' }, 'which tent is the cheapest?'], [12, { 0: '# Family tents', 6: guide }, 'which family tent is the cheapest?'],
    [12, { 0: '# Shop', 6: '## Tents on sale' }, 'which tent is the cheapest?'], [6, { 0: '# Shop', 6: '## Tents on sale' }, 'which tent on sale is the cheapest?', 'which of the tents on sale is the cheapest?'],
    [6, { 0: '# Shop', 6: '## Tents' }, 'which tent is the cheapest?'], [6, { 0: '# Shop', 6: '## Hats' }, 'which hat is the cheapest?'], [12, { 0: '# Shop', 6: '## Hats' }, 'which tent is the cheapest?'],
    // Another heading about something else shows that they are kinds of goods.
    [4, { 0: '# Shop', 4: '## Tents and tarps', 8: '## Lamps' }, 'which tent is the cheapest?'], [12, { 0: '# Shop', 4: '## Family tents', 8: '## Small tents' }, 'which tent is the cheapest?'], [4, { 0: '# Shop', 4: '## Family tents', 8: '## Small tents' }, 'which family tent is the cheapest?'],
  ]) for (const ask of asks) { const page = goods.flatMap(([n, p], i) => [...(heads[i] ? [heads[i]] : []), `[${n}](/p/${n})`, 'Room for two', `$${p}.00`]); assert.match(ranked(page, ask), new RegExp(`^(?:Compared|Sorted) by the app over ${rows} rows(?: under "[^"]*")?[.,]`), `${JSON.stringify(heads)}: ${ask}`) }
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
  // What the red ones do not have, none of them has.
  assert.match(now('And which one is the best rated?', red), /^Checked by the app: these rows say nothing about ratings\.[^\n]*\n\| $/)
  assert.match(now('And the most expensive?', 'What is the cheapest lamp that is not green?'), /^Sorted by the app over 10 rows[^\n]* take the first one that is what the request asks for:\n1\. \$210: Bergen 4 /)
})
test('A list that goes on tells the first one only in the order that it has', () => {
  const list = T('# | Firm | Worth | Today', '1 | Kiruna | $512 M | 1.2 %', '2 | Fjord | $431 M | -0.4 %', '3 | Nordair | $388 M | 3.1 %', '4 | Skylet | $275 M | -2.2 %', '5 | Bergen | $260 M | 0.8 %', '6 | Vesper | $214 M | -0.1 %'), end = [{ name: 'Next', line: list.length, ref: 1 }]
  assert.match(ranked(list, 'which firm is worth the most?', end), /The list goes on, but it is sorted by this\. Use this[^\n]*\n- Worth, highest: \$512 M: 1 \| Kiruna/)
  for (const ask of ['which firm gained the most today?', 'which firm lost the most today?', 'which firm grew the most?', 'which firm is worth the least?', 'which firm is the biggest?']) { assert.equal(ranked(list, ask, end), '', ask); assert.match(ranked(list, ask), /over 6 rows/, ask) }
})
