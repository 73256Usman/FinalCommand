'use strict'
// What the app adds up behind a small table that was read, so that the model does not do it in its head. A wrong sum would be told as if it were right.
const test = require('node:test'), assert = require('node:assert/strict')
const { sums } = require('../app/table-sums.cjs'), { label, table, before } = require('../app/project-evidence.cjs')
const line = (text) => sums(table({ file: 'x.csv', rows: text.split('\n') }))
const all = (text, want) => assert.equal(line(text), want && 'Added up by the app, ' + want, text)

test('Costs beside each other: every column, every row, and all of it', () => {
  all('month,rent,food,gym\nOctober,1200,410,30\nNovember,1200,385,30\nDecember,1200,520,30', 'all 3 rows: rent 3600, food 1315, gym 90. By month, all columns together: October 1640, November 1615, December 1750. Everything together: 5005.')
  all('category,October,November\nrent,1200,1200\nfood,410,385', 'all 2 rows: October 1610, November 1585. By category, all columns together: rent 2400, food 795. Everything together: 3195.')
  // One name that no list knows is a cost like the others. An empty cell is nothing, and cents stay cents.
  all('month,rent,food,netflix\nOctober,$1200,$410.50,$12.99\nNovember,$1200,,$12.99', 'all 2 rows: rent 2400, food 410.50, netflix 25.98. By month, all columns together: October 1623.49, November 1212.99. Everything together: 2836.48.')
  // A month with several rows says what it is made of.
  all('date,groceries,fuel\n2026-11-02,45,60\n2026-11-09,32,0\n2026-12-03,40,58', 'all 3 rows: groceries 117, fuel 118. By month, all columns together: November 137 (groceries 77, fuel 60), December 98. Everything together: 235.')
})
test('The lowest and the highest of many months', () => {
  // Heard on a real PC: "Spending ranges from 1933 in January to 2250 in December." These were the first and the last month, and the highest was August.
  const year = (...food) => 'month,rent,food\n' + food.map((n, i) => `${'January February March April May June'.split(' ')[i]},1200,${n}`).join('\n')
  all(year(400, 380, 520, 410, 390), 'all 5 rows: rent 6000, food 2100. By month, all columns together: January 1600, February 1580, March 1720, April 1610, May 1590. Lowest month: February 1580. Highest month: March 1720. Everything together: 8100.')
  // Two that are alike are neither, and up to four are seen at a glance.
  all(year(380, 380, 520, 410, 390), 'all 5 rows: rent 6000, food 2080. By month, all columns together: January 1580, February 1580, March 1720, April 1610, May 1590. Highest month: March 1720. Everything together: 8080.')
  assert.doesNotMatch(line(year(400, 380, 520, 410)), /owest|ighest/)
  // The highest shop is not the dearest purchase.
  all('date,shop,amount\n' + 'Lidl Aldi Shell Zara Cinema Lidl'.split(' ').map((s, i) => `2026-11-0${i + 1},${s},${20 + i * 3}`).join('\n'), 'all 6 rows: amount 165. By shop: Lidl 55, Aldi 23, Shell 26, Zara 29, Cinema 32.')
})
test('A list of purchases: every shop and every kind of thing has its months beside it', () => {
  all('date,shop,category,amount\n2026-11-02,Lidl,groceries,45\n2026-11-09,Shell,fuel,60\n2026-12-03,Lidl,groceries,40\n2026-12-08,Shell,fuel,58',
    'all 4 rows: amount 203. By month: November 105, December 98. By shop: Lidl 85 (November 45, December 40), Shell 118 (November 60, December 58). By category: groceries 85 (November 45, December 40), fuel 118 (November 60, December 58).')
  // Without a date it is the first column that repeats itself. One where every row has its own words is no group.
  all('what,person,kind,cost\nTrain,Kim,travel,40\nHotel,Lee,stay,220\nTaxi,Kim,travel,18', 'all 3 rows: cost 278. By person: Kim 58, Lee 220. By kind: travel 58 (Kim 58), stay 220 (Lee 220).')
  // A number that only counts the rows takes nothing away.
  all('id,date,shop,amount\n1,2026-11-02,Lidl,45\n2,2026-11-09,Shell,60\n3,2026-12-02,Lidl,12', 'all 3 rows: amount 117. By month: November 105, December 12. By shop: Lidl 57 (November 45, December 12), Shell 60 (November 60).')
  all('month,category,planned,actual\nOctober,rent,1200,1210\nOctober,food,400,410\nNovember,rent,1200,1200\nNovember,food,400,385', 'all 4 rows: planned 3200, actual 3205. By month: October (planned 1600, actual 1620), November (planned 1600, actual 1585).')
})
test('What does not belong together is not added up', () => {
  // The price of one piece, what is left, how much somebody weighs, two currencies, and a minus beside a plus.
  for (const text of ['item,quantity on hand,price\npen,10,2\nbook,2,12', 'date,weight\n2026-11-01,81.2\n2026-12-01,80.1', 'date,price\n2026-11-02,1.71\n2026-12-02,1.74', 'name,phone,age\nAnn,5551234,41\nBen,5559876,37', 'item,cost\nbook,$12\npen,€3', 'item,amount,currency\nbook,12,USD\npen,3,EUR', 'text,amount\nLidl,-45\nSalary,3000', 'city,population\nRome,2800000\nOslo,700000', 'month,rent\nOctober,1200'])
    assert.ok(!/(?:price|weight|phone|age|cost|amount|population|rent) \d/.test(line(text)), text + '\n' + line(text))
  all('date,text,amount,balance\n2026-12-01,Lidl,45.20,1954.80\n2026-12-02,Shell,60.00,1894.80', 'all 2 rows: amount 105.20.')
  // Days, people and what is saved are no costs of the trip or of the month, and a plan is no second cost.
  all('trip,people,flight,hotel,days\nRome,2,220,540,3\nOslo,3,180,610,4', 'all 2 rows: people 5, flight 400, hotel 1150, days 7. By trip, flight + hotel together: Rome 760, Oslo 790. flight + hotel together: 1550.')
  all('month,income,rent,food,savings,left\nOctober,3000,1200,410,200,1190\nNovember,3000,1200,385,300,1115', 'all 2 rows: income 6000, rent 2400, food 795, savings 500. By month, rent + food together: October 1610, November 1585. rent + food together: 3195.')
  all('month,rent planned,rent actual\nOctober,1200,1210\nNovember,1200,1190', 'all 2 rows: rent planned 2400, rent actual 2400.')
  all('category,2025,2026\nrent,13800,14400\nfood,4300,4550', 'all 2 rows: 2025 18100, 2026 18950.')
})
test('Income is not added to the costs, and a row of totals not to the rows above it', () => {
  all('category,amount\nSalary,3000\nBonus,200\nRent,1200\nFood,400', 'the 2 rows without income: amount 1600. Income: amount 3200.')
  all('date,text,category,amount\n2026-11-02,Employer,salary,3000\n2026-11-09,Lidl,groceries,32\n2026-12-03,Aldi,groceries,40\n2026-12-08,Shell,fuel,60', 'the 3 rows without income: amount 132. By month: November 32, December 100. By category: groceries 72 (November 32, December 40), fuel 60 (December 60).')
  all('category,October,November\nSalary,3000,3100\nRent,1200,1200\nFood,410,385', 'the 2 rows without income: October 1610, November 1585. By category, all columns together: Rent 2400, Food 795. Everything together: 3195. Income: Everything together: 6100.')
  all('month,rent,food\nOctober,1200,410\nNovember,1200,385\nTotal,2400,795', 'all 3 rows: By month, all columns together: October 1610, November 1585, Total 3195.')
  all('month,rent,food,total\nOctober,1200,410,1610\nNovember,1200,385,1585', 'all 2 rows: rent 2400, food 795, total 3195.')
  for (const row of ['Total,1600', 'Left over,1400', 'Refund,30']) all('category,amount\nRent,1200\nFood,400\n' + row, '')
})
test('The month of a date, in the forms that people write', () => {
  const by = (...days) => /By month: ([^.]*)/.exec(line('date,amount\n' + days.map((d, i) => `${d},${10 ** i}`).join('\n')))?.[1] || ''
  for (const days of [['2026-11-02', '2026-11-03', '2026-12-04'], ['02.11.2026', '03.11.2026', '04.12.2026'], ['11/02/2026', '11/23/2026', '12/04/2026'], ['23/11/2026', '02/11/2026', '04/12/2026'], ['Nov 2', 'Nov 3', 'Dec 4'], ['2 Nov 2026', '3 Nov 2026', '4 Dec 2026'], ['November', 'November', 'December']]) assert.equal(by(...days), 'November 11, December 100', days.join(' '))
  assert.equal(by('2025-11-02', '2025-11-03', '2026-11-04'), 'November 2025 11, November 2026 100')
  // March or April: then nothing is said about a part, or "at Lidl in March" would get all of Lidl.
  all('date,shop,amount\n03/04/2026,Lidl,45\n04/05/2026,Shell,60\n04/06/2026,Lidl,32', 'all 3 rows: amount 137.')
  // May is a name here, and a year is no month.
  all('name,amount\nMay,5\nAnn,7\nMay,8', 'all 3 rows: amount 20. By name: May 13, Ann 7.')
  all('shop,year,amount\nLidl,2025,300\nLidl,2026,320\nShell,2026,90', 'all 3 rows: amount 710. By year: 2025 300, 2026 410. By shop: Lidl 620 (2025 300, 2026 320), Shell 90 (2026 90).')
})
test('Sums of tables that are made by chance are right to the cent', () => {
  let seed = 7
  const any = (n) => (seed = (seed * 48271) % 2147483647) % n, pick = (l) => l[any(l.length)], cents = (s) => Math.round(Number(s) * 100), sum = (l) => l.reduce((a, b) => a + b, 0)
  let seen = 0
  for (let i = 0; i < 300; i++) {
    const money = i % 3 ? (n) => (n / 100).toFixed(2) : (n) => String(n), value = () => (i % 3 ? 1 + any(20000) : 1 + any(2000)), of = (n) => (i % 3 ? n : n * 100)
    if (i % 2) {
      const list = Array.from({ length: 2 + any(30) }, () => ({ month: pick(['October', 'November', 'December']), shop: pick(['Lidl', 'Aldi', 'Shell', 'Zara']), category: pick(['groceries', 'fuel', 'fun']), n: value() }))
      const said = line('date,shop,category,amount\n' + list.map((x) => `2026-${{ October: 10, November: 11, December: 12 }[x.month]}-${10 + any(18)},${x.shop},${x.category},${money(x.n)}`).join('\n')), total = (...names) => of(sum(list.filter((x) => names.every((n) => [x.month, x.shop, x.category].includes(n))).map((x) => x.n)))
      assert.equal(cents(/amount ([\d.]*\d)/.exec(said)[1]), total(), said)
      for (const [, , name, sumOf, inside] of said.matchAll(/(: |, )(\p{L}+) ([\d.]*\d)(?: \(([^)]*)\))?(?=[,.])/gu)) {
        if (name === 'amount') continue
        assert.equal(cents(sumOf), total(name), name + '\n' + said); seen++
        if (inside) for (const part of inside.split(', ')) { const [other, n] = part.split(' '); assert.equal(cents(n), total(name, other), name + ' ' + other + '\n' + said); seen++ }
      }
    } else {
      const months = 'January February March April May June July August September October November December'.split(' ').slice(any(11)), heads = ['rent', 'food', 'fuel', 'gym', 'travel'].slice(any(4)), rows = months.map(() => heads.map(value))
      const said = line(['month', ...heads].join() + '\n' + months.map((m, r) => [m, ...rows[r].map(money)].join()).join('\n')), n = (name) => cents(new RegExp(name + ' ([\\d.]*\\d)').exec(said)[1])
      heads.forEach((h, c) => assert.equal(n(h), of(sum(rows.map((r) => r[c]))), h + '\n' + said))
      months.forEach((m, r) => assert.equal(n(m), of(sum(rows[r])), m + '\n' + said))
      assert.equal(n('Everything together:'), of(sum(rows.flat())), said); seen += 3
      for (const [w, f] of [['lowest', Math.min], ['highest', Math.max]]) {
        const sums = rows.map(sum), at = sums.flatMap((x, r) => (x === f(...sums) ? [months[r]] : [])), [, name, x] = new RegExp(w + ' month: (\\w+) ([\\d.]*\\d)', 'i').exec(said) || []
        assert.deepEqual([name, x && cents(x)], months.length < 5 || at.length > 1 ? [undefined, undefined] : [at[0], of(f(...sums))], w + '\n' + said)
      }
    }
  }
  assert.ok(seen > 2000, String(seen))
})
// What the model sees of the files that were read for this request.
const BUDGET = 'month,rent,food,gym\nOctober,1200,410,30\nNovember,1200,385,30\nDecember,1200,520,30', LINE = '\nAdded up by the app, all 3 rows: rent 3600, food 1315, gym 90. By month, all columns together: October 1640, November 1615, December 1750. Everything together: 5005.'
const call = (id, name, args) => ({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] })
function view(ask, files, after = []) {
  const body = { messages: [{ role: 'system', content: 's' }, { role: 'user', content: ask }, ...Object.entries(files).flatMap(([name, text], i) => {
    const lines = text.split('\n')
    return [call('r' + i, 'read', { file_path: name }), { role: 'tool', tool_call_id: 'r' + i, content: `<path>C:/work/${name}</path>\n<type>file</type>\n<content>\n${lines.map((l, n) => `${n + 1}: ${l}`).join('\n')}\n\n(End of file - total ${lines.length} lines)\n</content>` }]
  }), ...after] }, was = body.messages.map((m) => m.content)
  label(body, { journal: { question: ask } })
  body.messages.forEach((m, i) => { if (m.role === 'tool' && m.content !== was[i]) assert.equal(before.get(m), was[i], 'what it said before is kept') })
  return body.messages.filter((m) => /^r\d/.test(m.tool_call_id)).map((m) => m.content)
}
test('The sums stand behind the table that was read', () => {
  const [short] = view('What does my budget add up to?', { 'budget.csv': BUDGET })
  assert.match(short, /^Current read, .*"dataRows":\[\{"month":"October","rent":"1200"/s); assert.ok(short.endsWith(LINE), short)
  // A table that would get too long in that form keeps its lines.
  const long = 'date,shop,category,amount\n' + Array.from({ length: 40 }, (_, i) => `2026-1${1 + (i % 2)}-${10 + (i % 18)},Lidl,groceries,${10 + i}`).join('\n'), [lines] = view('What did I spend at Lidl?', { 'expenses.csv': long })
  assert.match(lines, /^<path>.*<\/content>\nAdded up by the app, all 40 rows: amount 1180\. By month: November 580, December 600\.$/s)
  // Several tables: each has its own sums, as long as they do not fill the chat.
  assert.equal(view('Compare my budget with my trips.', { 'budget.csv': BUDGET, 'trips.csv': 'trip,flight,hotel\nRome,220,540\nOslo,180,610' }).filter((s) => /Added up by the app/.test(s)).length, 2)
  const many = view('What did I spend in all these years?', Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`y${i}.csv`, 'date,shop,category,amount\n' + Array.from({ length: 24 }, (_, k) => `2026-${String(1 + (k % 12)).padStart(2, '0')}-1${k % 9},Shop ${k % 5},kind ${k % 3},${k + i}.50`).join('\n')]))), sizes = many.map((s) => s.split('Added up by the app')[1]?.length || 0)
  assert.ok(sizes.at(-1) > 200 && sizes.reduce((a, b) => a + b, 0) <= 3000, sizes.join(' '))
})
test('Which requests get the sums', () => {
  const has = (ask, after) => view(ask, { 'budget.csv': BUDGET }, after)[0].includes(LINE)
  for (const ask of ['What does my budget add up to?', 'How much was the food in November?', 'Write me a short summary of my budget.', 'Write a summary of the numbers in my budget.', 'Create an overview of my budget.', 'Give me a report on my budget.']) assert.ok(has(ask), ask)
  // A change needs the lines of the file, a workbook adds up by itself, and a copy holds what the file holds.
  for (const ask of ['Change the rent in November to 1250 in my budget.', 'Add a row for January to my budget.', 'Make an Excel file with totals from my budget.', 'Copy my budget word for word.', 'Write summary.json with the numbers of my budget.', 'Generate a chart of my budget.']) assert.ok(!has(ask), ask)
  // Behind a change the sums of the old lines are wrong.
  const ask = 'What does my budget add up to now?', done = (id) => ({ role: 'tool', tool_call_id: id, content: 'Done.' })
  assert.ok(!has(ask, [call('e1', 'edit', { file_path: 'C:/work/budget.csv', old_string: '410', new_string: '420' }), done('e1')]))
  assert.ok(!has(ask, [call('p1', 'run_python', { code: 'x' }), { role: 'tool', tool_call_id: 'p1', content: '{"stdout":"","fileChanges":["C:/work/budget.csv"]}' }]))
  assert.ok(has(ask, [call('e1', 'edit', { file_path: 'C:/work/notes.txt', old_string: 'a', new_string: 'b' }), done('e1')]))
})
test('A script is demanded only for what does not stand there', () => {
  const { calculationHint } = require('../app/harness-intel.cjs'), { outcomes } = require('../app/tool-safety.cjs')
  const demands = (ask, files = { 'budget.csv': BUDGET }, more = []) => {
    const messages = [{ role: 'user', content: ask }, ...Object.entries(files).flatMap(([name, text], i) => { const lines = text.split('\n'); return [call('r' + i, 'read', { file_path: name }), { role: 'tool', tool_call_id: 'r' + i, content: `<path>C:/work/${name}</path>\n<type>file</type>\n<content>\n${lines.map((l, n) => `${n + 1}: ${l}`).join('\n')}\n\n(End of file - total ${lines.length} lines)\n</content>` }] }), ...more]
    return /run_python/.test(calculationHint(ask, messages.flatMap((m) => m.tool_calls || []), outcomes(messages), messages))
  }
  // On a real PC the first word of such an answer came after 9 to 13 seconds, and after 3 to 4 without the script.
  for (const ask of ['How much did I spend on food in total, according to my budget?', 'What is the total of my budget?', 'How much did I spend in total in November according to budget.csv?', "What's the sum of the food?", 'What does my budget_2027.csv come to in total?']) assert.ok(!demands(ask), ask)
  for (const ask of ['What did I spend in total without the rent?', 'What did food and gym cost in total?', 'What is the average of the food?', 'What is the total from October 5 to November 3?', 'What is the total of the first two months?', 'What percentage of the total is rent?', 'How many months are there in total?', 'What do I save in total if I cancel the gym?', 'What is the total per week?', 'Save the totals of my budget to totals.csv.', 'Make an Excel file with the totals of my budget.', 'What is the total of the food minus the gym?']) assert.ok(demands(ask), ask)
  const ask = 'How much did I spend in total?', long = 'month,rent\n' + Array.from({ length: 50 }, (_, i) => `May,${i}`).join('\n')
  assert.ok(demands(ask, { 'long.csv': long }) && demands(ask, { 'prices.csv': 'item,price,stock\npen,2,10\nbook,12,4' }) && demands(ask, { 'budget.csv': BUDGET, 'long.csv': long }), 'a table without sums')
  assert.ok(demands(ask, { 'budget.csv': BUDGET }, [call('e1', 'edit', { file_path: 'C:/work/budget.csv', old_string: '410', new_string: '420' }), { role: 'tool', tool_call_id: 'e1', content: 'Done.' }]), 'behind a change')
  assert.ok(demands(ask, { 'budget.csv': BUDGET }, [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:,' } }] }]), 'beside a picture no table gets its sums')
})
