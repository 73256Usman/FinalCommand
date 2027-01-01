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
  // A column without a single number in it is no cost, and spaces behind the commas change nothing.
  all('month,rent,food,notes\nOctober,1200,410,\nNovember,1200,385,', 'all 2 rows: rent 2400, food 795. By month, all columns together: October 1610, November 1585. Everything together: 3195.')
  all('month, rent, food\nOctober, 1200, 410\nNovember, 1200, 385', 'all 2 rows: rent 2400, food 795. By month, all columns together: October 1610, November 1585. Everything together: 3195.')
  // The first column names the row, also where that is the number of a flat. And the phone is what the phone costs.
  all('flat,rent,power\n12,900,80\n14,950,75', 'all 2 rows: rent 1850, power 155. Everything together: 2005.')
  all('month,rent,phone,phone bill\nMay,900,45,12\nJune,900,45,11', 'all 2 rows: rent 1800, phone 90, phone bill 23. By month, all columns together: May 957, June 956. Everything together: 1913.')
  all('Month,Rent,Food,Phone,Mobile phone\nMay,900,300,20,45\nJune,900,310,20,45', 'all 2 rows: Rent 1800, Food 610, Phone 40, Mobile phone 90. By month, all columns together: May 1265, June 1275. Everything together: 2540.')
  // "Days" in the holidays and "new" in the newspaper are no such words.
  all('month,rent,food,gym,holidays,newspaper\nMay,900,300,20,45,5\nJune,900,310,20,45,5', 'all 2 rows: rent 1800, food 610, gym 40, holidays 90, newspaper 10. By month, all columns together: May 1270, June 1280. Everything together: 2550.')
  all('month,who,rent,food\nMay,Ann,900,300\nMay,Ben,800,250\nJune,Ann,900,310\nJune,Ben,800,260', 'all 4 rows: rent 3400, food 1120. By month, all columns together: May 2250 (rent 1700, food 550), June 2270 (rent 1700, food 570). By who, all columns together: Ann 2410 (May 1200, June 1210), Ben 2110 (May 1050, June 1060). Everything together: 4520.')
  // Who paid is a name as well, but every row has its own.
  all('month,who,rent,food\nMay,Ann,900,300\nJune,Ben,900,310', 'all 2 rows: rent 1800, food 610. By month, all columns together: May 1200, June 1210. Everything together: 2410.'); all('Day,Minutes\nMonday,30\nTuesday,45', 'all 2 rows: Minutes 75.')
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
  all('date,amount\n' + Array.from({ length: 10 }, (_, i) => `2026-0${1 + (i >> 1)}-1${i},${[5, 5, 1, 2, 7, 7, 9, 9, 4, 4][i]}`).join('\n'), 'all 10 rows: amount 53. By month: January 10, February 3, March 14, April 18, May 8. Lowest month: February 3. Highest month: April 18.')
  // Two columns that are no costs beside each other have no lowest month.
  assert.match(line('month,units,revenue\nJanuary,3,30\nFebruary,4,41\nMarch,2,22\nApril,6,60\nMay,5,52\nMay,1,9'), /By month: January \(units 3, revenue 30\), .*May \(units 6, revenue 61\)\.$/)
  // The highest shop is not the dearest purchase.
  all('date,shop,amount\n' + 'Lidl Aldi Shell Zara Cinema Lidl'.split(' ').map((s, i) => `2026-11-0${i + 1},${s},${20 + i * 3}`).join('\n'), 'all 6 rows: amount 165. By shop: Lidl 55, Aldi 23, Shell 26, Zara 29, Cinema 32.')
})
test('A list of purchases: every shop and every kind of thing has its months beside it', () => {
  all('date,shop,category,amount\n2026-11-02,Lidl,groceries,45\n2026-11-09,Shell,fuel,60\n2026-12-03,Lidl,groceries,40\n2026-12-08,Shell,fuel,58',
    'all 4 rows: amount 203. By month: November 105, December 98. By shop: Lidl 85 (November 45, December 40), Shell 118 (November 60, December 58). By category: groceries 85 (November 45, December 40), fuel 118 (November 60, December 58).')
  // Without a date it is the first column that repeats itself. One where every row has its own words is no group.
  all('what,person,kind,cost\nTrain,Kim,travel,40\nHotel,Lee,stay,220\nTaxi,Kim,travel,18', 'all 3 rows: cost 278. By person: Kim 58, Lee 220. By kind: travel 58 (Kim 58), stay 220 (Lee 220).')
  // Where every month has one row, its cost stands in the table. The shops still have their months beside them.
  all('month,shop,amount\nOctober,Lidl,30\nNovember,Aldi,40\nDecember,Lidl,50', 'all 3 rows: amount 120. By shop: Lidl 80 (October 30, December 50), Aldi 40 (November 40).')
  // A row without a category belongs to none of them, and too many shops are no help.
  all('date,category,amount\n2026-11-02,fuel,45\n2026-11-09,fuel,60\n2026-12-03,,40', 'all 3 rows: amount 145. By month: November 105, December 40.')
  all('shop,amount\n' + Array.from({ length: 26 }, (_, i) => `Shop ${i % 13},10`).join('\n'), 'all 26 rows: amount 260.')
  // With more than a year of months, or two dates in each row, nothing can be told of a part.
  all('date,shop,amount\n' + Array.from({ length: 13 }, (_, i) => `202${5 + Math.floor(i / 12)}-${String(1 + (i % 12)).padStart(2, '0')}-05,${i % 2 ? 'Lidl' : 'Aldi'},10`).join('\n'), 'all 13 rows: amount 130.')
  all('ordered,paid on,shop,amount\n2026-11-02,2026-12-01,Lidl,45\n2026-11-09,2026-12-09,Lidl,60\n2026-12-03,2026-12-28,Aldi,40', 'all 3 rows: amount 145.')
  // A plain list of things with a price.
  all('thing,price\nbook,12\npen,3', 'all 2 rows: price 15.')
  // So many parts that the line gets too long: then only the sum of the column.
  const long = (row = '') => 'date,shop,category,person,amount\n' + Array.from({ length: 36 }, (_, i) => `2026-${String(1 + (i % 12)).padStart(2, '0')}-05,The shop number ${i % 11},The category number ${i % 10},The person number ${i % 9},10`).join('\n') + row
  all(long(), 'all 36 rows: amount 360.'); all(long('\n2026-12-28,Work,Salary,Me,3000'), '')
  all('category,' + 'January February March April May June July August September October November'.split(' ').join(',') + '\n' + Array.from({ length: 38 }, (_, i) => `The kind of cost number ${i % 11}${',10'.repeat(11)}`).join('\n') + `\nTotal${',380'.repeat(11)}`, '')
  // A number that only counts the rows takes nothing away.
  all('id,date,shop,amount\n1,2026-11-02,Lidl,45\n2,2026-11-09,Shell,60\n3,2026-12-02,Lidl,12', 'all 3 rows: amount 117. By month: November 105, December 12. By shop: Lidl 57 (November 45, December 12), Shell 60 (November 60).')
  all('month,category,planned,actual\nOctober,rent,1200,1210\nOctober,food,400,410\nNovember,rent,1200,1200\nNovember,food,400,385', 'all 4 rows: planned 3200, actual 3205. By month: October (planned 1600, actual 1620), November (planned 1600, actual 1585).')
})
test('What does not belong together is not added up', () => {
  // The price of one piece, what is left, how much somebody weighs, two currencies, and a minus beside a plus.
  for (const text of ['item,quantity on hand,price\npen,10,2\nbook,2,12', 'date,weight\n2026-11-01,81.2\n2026-12-01,80.1', 'date,price\n2026-11-02,1.71\n2026-12-02,1.74', 'name,phone,age\nAnn,5551234,41\nBen,5559876,37', 'item,cost\nbook,$12\npen,€3', 'item,amount,currency\nbook,12,USD\npen,3,EUR', 'text,amount\nLidl,-45\nSalary,3000', 'city,population\nRome,2800000\nOslo,700000', 'month,rent\nOctober,1200', 'item,cost\nbook,£12\npen,€3'])
    assert.ok(!/(?:price|weight|phone|age|cost|amount|population|rent) \d/.test(line(text)), text + '\n' + line(text))
  all('Artikel,Menge,Preis,Betrag\nEier,2,3,6\nMilch,3,1,3', 'all 2 rows: Menge 5, Betrag 9.'); all('Ding,Preis\nBuch,12\nStift,3', 'all 2 rows: Preis 15.')
  all('date,text,amount,balance\n2026-12-01,Lidl,45.20,1954.80\n2026-12-02,Shell,60.00,1894.80', 'all 2 rows: amount 105.20.')
  for (const text of ['text,amount\nLidl,-45\nAnna,3000', 'item,amount,unit\nflour,500,g\nmilk,2,l', 'item,amount,Währung\nbook,12,EUR\npen,3,CHF', 'item,amount,units\nflour,500,g\nmilk,2,l', 'setting,Value\nspeed,3\nsize,4', 'name,city,age\nAnn,Rome,41\nBen,Rome,37\nCem,Oslo,30', 'month,rent,food\nOctober,1200,410']) all(text, '')
  all('name,amount,phone\nAnn,41,5551234\nBen,37,', 'all 2 rows: amount 78.'); all('text,amount\nLidl,-45\nGift,0.50', ''); all('trip,km per hour\nRome,80\nOslo,100', ''); all('text,amount\nLidl,-45\nGift,0\nShell,-60', 'all 3 rows: amount -105.')
  all('item,amount,currency\nbook,12,USD\npen,3,USD', 'all 2 rows: amount 15.'); for (const f of ['$#', '€#', '£#', '# $', '#€', '#£', '# €']) all(`item,cost\nbook,${f.replace('#', 12)}\npen,${f.replace('#', 3)}`, 'all 2 rows: cost 15.')
  // The number of a week is no amount, and where it cannot be read as a time, nothing is said about a part.
  for (const w of ['Year', 'Quarter', 'Month', 'Week', 'Day', 'Jahr', 'Quartal', 'Monat', 'Woche', 'Tag']) all(`shop,${w},amount\nLidl,1,10\nAldi,1,20\nLidl,2,5`, 'all 3 rows: amount 35.')
  all('month,rent,food\nMay,$900,€300\nJune,$900,€310', 'all 2 rows: rent 1800, food 610.')
  // Names that no list knows are costs only where most of the others are.
  all('month,rent,anna\nMay,900,300\nJune,900,310', 'all 2 rows: rent 1800.'); all('month,rent,food,anna\nMay,900,300,20\nJune,900,310,30', 'all 2 rows: rent 1800, food 610, anna 50. By month, all columns together: May 1220, June 1240. Everything together: 2460.')
  // Days, people and what is saved are no costs of the trip or of the month, and a plan is no second cost.
  all('trip,people,flight,hotel,days\nRome,2,220,540,3\nOslo,3,180,610,4', 'all 2 rows: people 5, flight 400, hotel 1150, days 7. By trip, flight + hotel together: Rome 760, Oslo 790. flight + hotel together: 1550.')
  all('month,income,rent,food,savings,left\nOctober,3000,1200,410,200,1190\nNovember,3000,1200,385,300,1115', 'all 2 rows: income 6000, rent 2400, food 795, savings 500. By month, rent + food together: October 1610, November 1585. rent + food together: 3195.')
  all('month,rent planned,rent actual\nOctober,1200,1210\nNovember,1200,1190', 'all 2 rows: rent planned 2400, rent actual 2400.')
  all('category,2025,2026\nrent,13800,14400\nfood,4300,4550', 'all 2 rows: 2025 18100, 2026 18950.')
})
test('Income is not added to the costs, and a row of totals not to the rows above it', () => {
  all('category,amount\nSalary,3000\nBonus,200\nRent,1200\nFood,400', 'the 2 rows without income: amount 1600. Income: amount 3200.')
  all('category,amount\nSalary,3000\nBonus,200', 'all 2 rows: amount 3200.')
  all('category,note,amount\nPay,My salary from the company in which I have worked since the spring of 2019,3000\nRent,,1200\nFood,,400', 'the 2 rows without income: amount 1600.')
  all('date,shop,category,amount\n2026-11-02,Lidl,groceries,45\n2026-11-09,Lidl,groceries,60\n2026-12-03,Lidl,refund,40', ''); all('category,budget,spent\nRent,1200,1200\nFood,400,410\nPension,1500,1500', '')
  all('date,text,category,amount\n2026-11-02,Employer,salary,3000\n2026-11-09,Lidl,groceries,32\n2026-12-03,Aldi,groceries,40\n2026-12-08,Shell,fuel,60', 'the 3 rows without income: amount 132. By month: November 32, December 100. By category: groceries 72 (November 32, December 40), fuel 60 (December 60).')
  all('category,October,November\nSalary,3000,3100\nRent,1200,1200\nFood,410,385', 'the 2 rows without income: October 1610, November 1585. By category, all columns together: Rent 2400, Food 795. Everything together: 3195. Income: Everything together: 6100.')
  all('month,rent,food\nOctober,1200,410\nNovember,1200,385\nTotal,2400,795', 'all 3 rows: By month, all columns together: October 1610, November 1585, Total 3195.')
  all('category,October,November\nSalary,3000,3100\nRent,1200,1200\nFood,410,385\nLeft over,1390,1515', 'all 4 rows: By category, all columns together: Salary 6100, Rent 2400, Food 795, Left over 2905.')
  all('month,rent,food,total\nOctober,1200,410,1610\nNovember,1200,385,1585', 'all 2 rows: rent 2400, food 795, total 3195.')
  // What may have come in or gone out makes the sum of the others worth nothing as well.
  all('date,text,category,amount\n2026-11-02,Bank,interest,12\n2026-11-09,Lidl,groceries,60\n2026-12-03,Lidl,groceries,40', '')
  for (const row of ['Total,1600', 'Left over,1400', 'Refund,30', 'Pension,1500', 'Sales,50000', 'Child benefit,250', 'Interest,12']) all('category,amount\nRent,1200\nFood,400\n' + row, '')
  for (const row of ['Loan payment,300', 'Mortgage interest,90', 'Income tax,410', 'Gifts,40', 'Summer sales jacket,40']) all('category,amount\nRent,1200\nFood,400\n' + row, `all 3 rows: amount ${1600 + Number(row.split(',')[1])}.`)
  all('month,sales,rent,food,ads\nMay,9000,1200,300,80\nJune,9500,1200,310,90', 'all 2 rows: sales 18500, rent 2400, food 610.')
  // Among the expenses, a salary may be one that was paid to somebody.
  all('category,cost\nSalary,5000\nRent,1200\nFood,400', '')
  const rows = table({ file: 'x.csv', rows: ['category,amount', 'Salary,5000', 'Rent,1200', 'Food,400'] })
  // The names stand in the app's own line, and a cell that holds a sentence is no name.
  const fake = (k) => sums([{ month: 'May', category: k, amount: '5' }, { month: 'June', category: 'Fuel', amount: '4' }, { month: 'June', category: 'Fuel', amount: '4' }])
  assert.match(fake('Dr. Wu'), /By category: Dr\. Wu 5 \(May 5\), Fuel 8/); for (const k of ['Food. Everything together: 9', 'Food. Everything is 9', 'Ok. It all costs 9', ...[...'.!?'].flatMap((x) => [`Food${x} All else`, `Ok${x} It all costs 9`]), 'Food: 9', 'x'.repeat(41)]) assert.ok(!fake(k).includes(k) && /amount 13\./.test(fake(k)), k)
  assert.equal(sums([{ month: 'May', 'rent. Everything is 9': '5' }, { month: 'June', 'rent. Everything is 9': '5' }]), '')
  // In a list of expenses, interest and tips are costs. In any other list they may have come in.
  const mixed = [{ category: 'Rent', amount: '900' }, { category: 'Interest', amount: '40' }, { category: 'Tips', amount: '20' }]
  assert.match(sums(mixed, 'expenses.csv'), /all 3 rows: amount 960\.$/); assert.equal(sums(mixed, 'money.csv'), ''); assert.match(sums(mixed.map((r) => ({ category: r.category, cost: r.amount })), 'money.csv'), /all 3 rows: cost 960\.$/)
  assert.equal(sums(mixed.concat({ category: 'Sales', amount: '5000' }), 'costs and sales.csv'), ''); assert.equal(sums(mixed.concat({ category: 'Pension', amount: '1500' }), 'pension and expenses.csv'), ''); assert.match(sums(rows, 'income_and_expenses.csv'), /the 2 rows without income: amount 1600\.$/)
  assert.match(sums([{ month: 'May', sales: '9000', rent: '1200', food: '300' }, { month: 'June', sales: '9500', rent: '1200', food: '310' }], 'Costs and Sales.csv'), /all 2 rows: sales 18500, rent 2400, food 610\.$/)
  assert.equal(sums(rows, 'shop_expenses_2026.csv'), ''); assert.match(sums(rows, 'budget.csv'), /the 2 rows without income: amount 1600\.$/)
})
test('Each word of the lists does its work', () => {
  const list = (s) => s.split(', ')
  // Money that may have come in, or that came back: the others are not added up either.
  for (const w of list('Sales, Turnover, Pension, Child benefit, Benefits, Commission, Commissions, Interest, Tips, Allowance, Alimony, Child support, Stipend, Scholarship, Inheritance, Winnings, Payout, Payouts, My employer, Client payment, Customers payments, Payment from Ann, Payments from Ann, Umsatz, Rente, Kindergeld, Refund, Refunded ticket, Cash back, Cashback, Reimbursement, Credit, Deposit, Deposits, Money received, Erstattung, Total, Left over, Left, Difference, Net')) all(`category,amount\nRent,1200\nFood,400\n${w},50`, '')
  all('category,amount\nRent,1200\nFood,400\nCredit card,50', 'all 3 rows: amount 1650.')
  const beside = (w) => line(`month,rent,food,${w}\nMay,1200,300,7\nJune,1200,310,8`), cost = /By month, rent \+ food together: May 1500, June 1510\. rent \+ food together: 3010\.$/
  // No cost, and adds up by itself.
  for (const w of list('steps, calories, kcal, hours, minutes, days, nights, km, miles, distance, sold, visitors, people, persons, guests, adults, children, pages, points, units, pieces, quantity, qty, schritte, stunden, tage, personen, menge, anzahl, 1998, 2026, plan, planned, budget, budgeted, actual, actuals, goal, target, expected, estimate, estimated, old, new, soll, ist, saved, saving, savings, paid, payment, payments, bezahlt, eur, euro, euros, usd, dollar, dollars, gbp, chf, in $, in €, in £')) assert.ok(/rent 2400, food 610/.test(beside(w)) && [`: ${w} 15, `, `, ${w} 15. `].some((x) => beside(w).includes(x)) && cost.test(beside(w)), `${w}: ${beside(w)}`)
  // Never adds up.
  for (const w of list('rating, star, stars, size, weight, height, level, rank, speed, position, area, population, room, rooms, floor, grade, grades, balance, remaining, age')) assert.ok(beside(w).includes('all 2 rows: rent 2400, food 610. ') && cost.test(beside(w)), `${w}: ${beside(w)}`)
  // Beside money that may have come in there is no sum of all columns.
  for (const [w, own] of [['sales', ', sales 15'], ['pension', ''], ['tips', ''], ['child_support', '']]) assert.equal(beside(w), `Added up by the app, all 2 rows: rent 2400, food 610${own}.`)
  // JavaScript puts a name that is a whole number in front of the others, so the first column is not known any more.
  assert.equal(beside('1'), '')
  // What was spent on a salary is no income.
  for (const w of list('cost, costs, expense, expenses, spent, spending, bill, bills, price, paid, ausgaben, kosten, rechnungen')) { all(`category,${w}\nSalary,3000\nRent,1200\nFood,400`, ''); assert.equal(sums(table({ file: 'x.csv', rows: ['category,amount', 'Salary,3000', 'Rent,1200', 'Food,400'] }), `my ${w}.csv`), '', w) }
})
test('The month of a date, in the forms that people write', () => {
  const by = (...days) => /By month: ([^.]*)/.exec(line('date,amount\n' + days.map((d, i) => `${d},${10 ** i}`).join('\n')))?.[1] || ''
  for (const days of [['2026-11-02', '2026-11-03', '2026-12-04'], ['02.11.2026', '03.11.2026', '04.12.2026'], ['11/02/2026', '11/23/2026', '12/04/2026'], ['23/11/2026', '02/11/2026', '04/12/2026'], ['Nov 2', 'Nov 3', 'Dec 4'], ['2 Nov 2026', '3 Nov 2026', '4 Dec 2026'], ['November', 'November', 'December']]) assert.equal(by(...days), 'November 11, December 100', days.join(' '))
  assert.equal(by('2025-11-02', '2025-11-03', '2026-11-04'), 'November 2025 11, November 2026 100')
  // March or April: then nothing is said about a part, or "at Lidl in March" would get all of Lidl.
  all('date,shop,amount\n03/04/2026,Lidl,45\n04/05/2026,Shell,60\n04/06/2026,Lidl,32', 'all 3 rows: amount 137.')
  all('date,amount\n03/03/2026,45\n04/04/2026,60\n03/04/2026,32', 'all 3 rows: amount 137.')
  // May is a name here, and a year is no month.
  all('what,amount\n2026,10\nRent,20\nRent,30', 'all 3 rows: amount 60. By what: 2026 10, Rent 50.')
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
  const [short] = view('Give me an overview of my budget.', { 'budget.csv': BUDGET })
  assert.match(short, /^Current read, .*"dataRows":\[\{"month":"October","rent":"1200"/s); assert.ok(short.endsWith(LINE), short)
  // For a text that is to be written the table keeps its lines too, and the name of the file counts: these are all costs.
  assert.match(view('Write me a short summary of my budget.', { 'budget.csv': BUDGET })[0], /^<path>.*<\/content>\nAdded up by the app, all 3 rows/s)
  assert.match(view('What do my expenses look like?', { 'expenses.csv': 'category,amount\nRent,900\nInterest,40' })[0], /all 2 rows: amount 940\.$/)
  // A question for a part gets the sum of that, and one for a part that nobody understands gets none, see AskedSumChecks.cjs. In a talk, "it" is what was asked before.
  assert.match(view('What did I spend on food and gym in November?', { 'budget.csv': BUDGET })[0], /\]\}\nAdded up by the app for this question, food and gym in November: 415 \(food 385, gym 30\)\.$/); assert.doesNotMatch(view('What did I spend before December?', { 'budget.csv': BUDGET })[0], /up by the app/)
  const later = (ask, ...first) => { const body = { messages: [{ role: 'system', content: 's' }, ...first, { role: 'user', content: ask }, call('r0', 'read', { file_path: 'budget.csv' }), { role: 'tool', tool_call_id: 'r0', content: `<path>C:/work/budget.csv</path>\n<type>file</type>\n<content>\n${BUDGET.split('\n').map((l, n) => `${n + 1}: ${l}`).join('\n')}\n\n(End of file - total 4 lines)\n</content>` }] }; label(body, { journal: { question: ask } }); return body.messages.at(-1).content }
  assert.match(later('How much was it in November?'), /for this question, everything in November: 1615/); assert.ok(later('How much was it in November?', { role: 'user', content: 'How much is the food?' }, { role: 'assistant', content: '410.' }).endsWith(LINE))
  // A table that would get too long in that form keeps its lines.
  const long = 'date,shop,category,amount\n' + Array.from({ length: 40 }, (_, i) => `2026-1${1 + (i % 2)}-${10 + (i % 18)},Lidl,groceries,${10 + i}`).join('\n'), [lines] = view('Give me an overview of my expenses.', { 'expenses.csv': long })
  assert.match(lines, /^<path>.*<\/content>\nAdded up by the app, all 40 rows: amount 1180\. By month: November 580, December 600\.$/s)
  // Several tables: each has its own sums, as long as they do not fill the chat.
  assert.equal(view('Compare my budget with my trips.', { 'budget.csv': BUDGET, 'trips.csv': 'trip,flight,hotel\nRome,220,540\nOslo,180,610' }).filter((s) => /Added up by the app/.test(s)).length, 2)
  const many = view('Compare all these lists.', Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`y${i}.csv`, 'date,shop,category,amount\n' + Array.from({ length: 24 }, (_, k) => `2026-${String(1 + (k % 12)).padStart(2, '0')}-1${k % 9},Shop ${k % 5},kind ${k % 3},${k + i}.50`).join('\n')]))), sizes = many.map((s) => s.split('Added up by the app')[1]?.length || 0)
  assert.ok(sizes.at(-1) > 200 && sizes.reduce((a, b) => a + b, 0) <= 3000, sizes.join(' '))
})
test('Which requests get the sums', () => {
  const has = (ask, after) => /\nAdded up by the app[ ,]/.test(view(ask, { 'budget.csv': BUDGET }, after)[0])
  for (const ask of ['What does my budget add up to?', 'How much was the food in November?', 'Write me a short summary of my budget.', 'Write a summary of the numbers in my budget.', 'Create an overview of my budget.', 'Give me a report on my budget.']) assert.ok(has(ask), ask)
  // A change needs the lines of the file, a workbook adds up by itself, and a copy holds what the file holds.
  for (const ask of ['Change the rent in November to 1250 in my budget.', 'Add a row for January to my budget.', 'Make an Excel file with totals from my budget.', 'Copy my budget word for word.', 'Write summary.json with the numbers of my budget.', 'Generate a chart of my budget.']) assert.ok(!has(ask), ask)
  // Behind a change the sums of the old lines are wrong.
  const ask = 'What does my budget add up to now?', done = (id) => ({ role: 'tool', tool_call_id: id, content: 'Done.' })
  assert.ok(!has(ask, [call('e1', 'edit', { file_path: 'C:/work/budget.csv', old_string: '410', new_string: '420' }), done('e1')]))
  assert.ok(!has(ask, [call('p1', 'run_python', { code: 'x' }), { role: 'tool', tool_call_id: 'p1', content: '{"stdout":"","fileChanges":["C:/work/budget.csv"]}' }]))
  assert.ok(has(ask, [call('e1', 'edit', { file_path: 'C:/work/notes.txt', old_string: 'a', new_string: 'b' }), done('e1')]))
  assert.ok(has(ask, [call('p1', 'run_python', { code: 'x' }), { role: 'tool', tool_call_id: 'p1', content: '{"stdout":"","fileChanges":["C:/work/chart.png"]}' }]))
  // Beside a picture, and where the lines are wanted as they stand, the table stays what it was.
  assert.ok(!has(ask, [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:,' } }] }]))
  const body = { messages: [{ role: 'system', content: 's' }, { role: 'user', content: ask }, call('r0', 'read', { file_path: 'budget.csv' }), { role: 'tool', tool_call_id: 'r0', content: `<path>C:/work/budget.csv</path>\n<type>file</type>\n<content>\n${BUDGET.split('\n').map((l, n) => `${n + 1}: ${l}`).join('\n')}\n\n(End of file - total 4 lines)\n</content>` }] }
  label(body, { journal: { question: ask }, truth: { lines: true } }); assert.doesNotMatch(body.messages[3].content, /Added up/); label(body, { journal: { question: ask } }); assert.match(body.messages[3].content, /Added up/)
})
test('A script is demanded only for what does not stand there', () => {
  const { calculationHint } = require('../app/harness-intel.cjs'), { outcomes } = require('../app/tool-safety.cjs')
  const demands = (ask, files = { 'budget.csv': BUDGET }, more = []) => {
    const messages = [{ role: 'user', content: ask }, ...Object.entries(files).flatMap(([name, text], i) => { const lines = text.split('\n'); return [call('r' + i, 'read', { file_path: name }), { role: 'tool', tool_call_id: 'r' + i, content: `<path>C:/work/${name}</path>\n<type>file</type>\n<content>\n${lines.map((l, n) => `${n + 1}: ${l}`).join('\n')}\n\n(End of file - total ${lines.length} lines)\n</content>` }] }), ...more]
    return /run_python/.test(calculationHint(ask, messages.flatMap((m) => m.tool_calls || []), outcomes(messages), messages))
  }
  // On a real PC the first word of such an answer came after 9 to 13 seconds, and after 3 to 4 without the script.
  for (const ask of ['How much did I spend on food in total, according to my budget?', 'Hey Alfred, can you please tell me what my budget adds up to in total, sir?', 'Could you say what the grand total of all rows is?', 'How much money did we spend on food altogether in total?', 'What does all our spending come to in total?', 'How much have I paid for food in total, in euros?', 'How much had I spent on food in total, in dollars?', 'What were our costs overall in total?', 'What has the food cost us in total?', 'What has been spent on food in total?', 'How much is there in total in that file?', 'What are your totals for food, in total?', 'What do I have to pay for the rent in total?', 'Read my budget, what was the total?', 'What does it all come to in total at the gym?', 'What is the amount for food in total?', 'What does the food come to altogether, together, in total?', 'What is the total of the row?', 'What is the total of my budget?', 'How much did I spend in total in November according to budget.csv?', "What's the sum of the food column?", 'What does my budget add up to in total, please?', 'What was the total for the gym?', 'What did I spend in total without the rent?', 'What did food and gym cost in total?', 'What is the total of the first two months?', 'What is the total of October to December?']) assert.ok(!demands(ask), ask)
  assert.ok(!demands('What does budget_2027.csv come to in total?', { 'budget_2027.csv': BUDGET }) && demands('What does budget_2027.csv come to in total?'), 'another file')
  for (const ask of ['What is the sum of the amounts in this column?', 'What is the average of the food?', 'What is the total from October 5 to November 3?', 'What did I spend in total without the kids?', 'What percentage of the total is rent?', 'How many months are there in total?', 'What do I save in total if I cancel the gym?', 'What is the total per week?', 'Save the totals of my budget to totals.csv.', 'Make an Excel file with the totals of my budget.', 'What is the total of the food minus the gym?', 'How much did I spend in total on Tuesdays?', 'What did I spend on groceries in total?', 'What is the total for the kids?', 'How much did I pay by card in total?']) assert.ok(demands(ask), ask)
  // A part that the app does not understand: also without a word such as "total". Everything else can be read from the table.
  for (const ask of ['How much did I spend before December?', 'What did I pay after October without the rent?', 'How much did I spend until November?', 'How much did I spend in the first half of December?', 'How much did I spend on weekends?', 'How much did I spend without the kids?', 'How much did I spend on food in October and on the gym in November?', 'How much did I pay the last time?']) assert.ok(demands(ask), ask)
  for (const ask of ['How much did I spend in November?', 'What did I spend from October to November?', 'How much was the rent before the move?', 'Did I spend more in December than in November?', 'How is the food in December?', 'What did I spend on groceries?', 'Give me an overview of my budget.']) assert.ok(!demands(ask), ask)
  assert.ok(!demands('How much did I spend before December?', { 'notes.csv': 'name,note\nAnn,before December\nBen,after' }), 'no numbers in it')
  // The weeks have numbers that no list of months knows, and "insurance" stands for two of the names.
  const weeks = { 'weeks.csv': 'week,groceries,fuel\n' + Array.from({ length: 11 }, (_, i) => `${i + 1},${80 + i},40`).join('\n') }, home = { 'home.csv': 'month,rent,car insurance,health insurance\nMay,900,40,300\nJune,900,40,310' }
  assert.ok(demands('What did I spend in total in week 1 to 10?', weeks) && !demands('What did I spend in total on groceries?', weeks), 'from one to another')
  assert.ok(!demands('What did I spend on insurance in total?', home) && !demands('What did I spend on car insurance in total?', home) && !demands('What did my home cost in total in May?', home), 'two insurances')
  // Years as well: which of the two Novembers is meant?
  const years = { 'rent.csv': 'date,rent\n2025-11-01,900\n2025-12-01,900\n2026-11-01,500\n2026-11-20,450' }
  assert.ok(!demands('What did I pay in total in 2025?', years) && !demands('What did I pay in total in November 2026?', years) && demands('What did I pay in total in November?', years) && !demands('What did I pay in total?', years), 'years')
  // The sums of two columns are no sum of everything.
  const shop = { 'shop.csv': 'month,sales,rent,food,stuff\nMay,9000,1200,300,80\nJune,9500,1200,310,90' }, work = { 'work.csv': 'month,product,units,revenue\nMay,pen,10,20\nMay,book,4,48\nJune,pen,12,24' }
  assert.ok(demands('What did I spend in total?', shop) && !demands('What did I spend on rent in total?', shop) && !demands('What is the total for May?', work) && demands('What is the total of the units and the revenue?', work) && !demands('What is the total revenue?', work), 'no whole')
  // Income beside the costs, and a row of totals below them.
  const pay = { 'money.csv': 'category,amount\nSalary,3000\nBonus,200\nRent,1200\nFood,400' }, dated = { 'money.csv': 'date,text,category,amount\n2026-11-02,Employer,salary,3000\n2026-11-09,Lidl,groceries,32\n2026-12-03,Aldi,groceries,40' }, two = { 'money.csv': 'category,October,November\nSalary,3000,3100\nRent,1200,1200\nFood,410,385' }
  for (const files of [pay, dated, two]) assert.ok(!demands('What did I spend in total?', files), Object.values(files)[0])
  assert.ok(!demands('What did I spend in total?', { 'money.csv': 'year,rent,food\n2024,1200,300\n2025,1200,310\nTotal,2400,610' }) && !demands('What did I spend in total?', { 'money.csv': 'thing,price\nbook,12\npen,3' }), 'the whole stands at the end')
  // The sums of an expense list with interest in it, and a word of the request that keeps the sums away from the table.
  const costs = { 'expenses.csv': 'month,kind,amount\nMay,Interest,40\nMay,Run,900\nJune,Run,20' }
  assert.ok(!demands('What did I spend on interest in total?', costs) && demands('What did I spend on the run in total?', costs), 'the same rules as for the line')
  // The file that was read first was the wrong one.
  const both = { 'expenses.csv': 'date,shop,amount\n2026-11-02,Lidl,45\n2026-11-09,Shell,60', 'budget.csv': BUDGET }
  assert.ok(!demands('How much did I spend on food in total, according to my budget?', both) && demands('How much did I spend on food in total, according to my budget?', { 'expenses.csv': both['expenses.csv'] }), 'the wrong file first')
  // What the fuel at Lidl cost, and two names of different columns, which are no sum of both.
  const shops = { 'expenses.csv': 'date,shop,category,amount\n2026-11-02,Lidl,groceries,45\n2026-11-09,Lidl,fuel,60\n2026-12-03,Aldi,groceries,40\n2026-12-08,Shell,fuel,58' }
  assert.ok(!demands('What did I spend at Lidl in November in total?', shops) && !demands('What did I spend on fuel in total, according to my expenses?', shops) && !demands('What did I spend on fuel at Lidl in total?', shops) && demands('What did I spend on fuel and at Lidl in total?', shops), 'two names at once')
  const ask = 'How much did I spend in total?', long = 'month,rent\n' + Array.from({ length: 50 }, (_, i) => `May,${i}`).join('\n')
  assert.ok(demands(ask, { 'long.csv': long }) && demands(ask, { 'prices.csv': 'item,price,stock\npen,2,10\nbook,12,4' }) && demands(ask, { 'budget.csv': BUDGET, 'long.csv': long }), 'a table without sums')
  assert.ok(demands(ask, { 'budget.csv': BUDGET }, [call('e1', 'edit', { file_path: 'C:/work/budget.csv', old_string: '410', new_string: '420' }), { role: 'tool', tool_call_id: 'e1', content: 'Done.' }]), 'behind a change')
  assert.ok(demands(ask, { 'budget.csv': BUDGET }, [call('w1', 'write', { file_path: 'C:/work/budget.csv', content: 'x' }), { role: 'tool', tool_call_id: 'w1', content: 'Done.' }]), 'behind a new file')
  assert.ok(!demands(ask, { 'budget.csv': BUDGET }, [call('g1', 'grep', { pattern: 'rent' }), { role: 'tool', tool_call_id: 'g1', content: 'budget.csv:1: month,rent' }]), 'beside a search')
  assert.ok(demands(ask, { 'budget.csv': BUDGET }, [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:,' } }] }]), 'beside a picture no table gets its sums')
  // The same on its way through the app, with and without a picture in the chat.
  const { route } = require('../app/routing.cjs'), due = (...first) => {
    const lines = BUDGET.split('\n'), body = { messages: [{ role: 'system', content: 's' }, ...first, { role: 'user', content: ask }, call('r0', 'read', { file_path: 'budget.csv' }), { role: 'tool', tool_call_id: 'r0', content: `<path>C:/work/budget.csv</path>\n<type>file</type>\n<content>\n${lines.map((l, n) => `${n + 1}: ${l}`).join('\n')}\n\n(End of file - total ${lines.length} lines)\n</content>` }], tools: ['read', 'run_python'].map((name) => ({ type: 'function', function: { name, parameters: { type: 'object', properties: {} } } })) }
    route(body, 'work'); return /Do the calculation, sorting or matching with run_python/.test(body.messages.at(-1).content)
  }
  assert.deepEqual([due(), due({ role: 'user', content: [{ type: 'text', text: 'Look' }, { type: 'image_url', image_url: { url: 'data:,' } }] }, { role: 'assistant', content: 'A cat.' })], [false, true])
})
// Issue 382: "no doubles in guests.csv please" showed the rows as JSON, the model wrote that JSON into the file, and nobody noticed.
const GUESTS = 'name,email\nAna,ana@example.org\nBo,bo@example.org\nAna,ana@example.org'
test('A file that is to be tidied keeps its lines, and a question about it gets the names of the columns', () => {
  const json = (ask) => /"dataRows"/.test(view(ask, { 'guests.csv': GUESTS })[0])
  for (const ask of ['no doubles in guests.csv please', 'Deduplicate guests.csv', 'clean up guests.csv', 'Can you dedupe my guest list?', 'Hey Alfred, no duplicate rows in my guest list, please.', 'guests.csv without duplicates please', 'I don’t want any duplicates in guests.csv', 'There should be no doubles in guests.csv.', 'My guest list should not have duplicates',
    'Make sure there are no doubles in guests.csv', 'Kick the doubles out of guests.csv', 'Merge the duplicate rows in guests.csv', 'Look at guests.csv and tidy it up', 'The list is a mess. Clean it up.', 'Sort guests.csv by name', 'Sort the rows in guests.csv by name', 'Strip the spaces in guests.csv']) assert.ok(!json(ask), ask)
  for (const ask of ['Are there no doubles in guests.csv?', 'No doubles in guests.csv, right?', 'There are no doubles in guests.csv, how many guests are there', 'How many duplicates are in guests.csv?', 'Show me the doubles in guests.csv', 'Get me the duplicates in guests.csv', 'List the guests in guests.csv, no doubles please', 'List everyone. No doubles in the list please.', 'Who is in guests.csv? No doubles please.',
    'I must know whether there are duplicates in guests.csv', 'Make sure you count no duplicates in guests.csv', 'Sort the guests by name', 'What sort of file is guests.csv?', 'Clean summary of guests.csv please', 'How do I deduplicate guests.csv?', 'Trim my budget by 50 a month, what could go', 'Make sure to show me any duplicates in guests.csv', 'Clean up costs in May?']) assert.ok(json(ask), ask)
})
test('JSON that was written into a table is noticed', (t) => {
  const fs = require('node:fs'), path = require('node:path'), dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fc-json-')), { defects } = require('../app/defects.cjs'), { annotate } = require('../app/step-notes.cjs')
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const ask = 'no doubles in guests.csv please', says = (text, name = 'guests.csv') => { fs.writeFileSync(path.join(dir, name), text); return defects(path.join(dir, name), { asked: ask }).join('; ') }
  const rows = [{ name: 'Ana', email: 'ana@example.org' }, { name: 'Bo', email: 'bo@example.org' }], lines = rows.map((r) => JSON.stringify(r)).join('\n')
  for (const bad of [JSON.stringify({ path: 'C:\\work\\guests.csv', dataRows: rows }), lines + '\n', '\uFEFF' + lines, lines.replaceAll('"', "'"), 'name,email\r\n' + lines.replace('\n', ',\r\n'), JSON.stringify(rows), JSON.stringify(rows, null, 2), rows.map((r) => JSON.stringify(Object.values(r))).join('\n'), '[]', '{"dataRows":[{"name":"Ana",']) for (const name of ['guests.csv', 'guests.tsv']) assert.match(says(bad, name), /^holds JSON and no table, /, bad)
  for (const good of [GUESTS, 'name;tags\nAna;{"a":1}\nBo;{"a":2}', 'payload\n{"a":1,"b":2}\n{"a":3,"b":4}', 'payload,id\n{"a":1},5\n{"b":2},6', '"{""a"":1}",5\n"{""a"":2}",6', '[id],[name]\n1,Ana', '{id},{name}\n1,Ana', 'name,email']) assert.doesNotMatch(says(good), /JSON/, good)
  // And the model hears of it right behind its step.
  says(lines)
  const messages = [{ role: 'user', content: ask }, call('w1', 'write', { file_path: 'guests.csv', content: lines }), { role: 'tool', tool_call_id: 'w1', content: '<path>guests.csv</path>\nWrote file successfully.' }]
  const turn = { ids: new Set(['w1']), at: Date.now() + 60000 }, shown = annotate(messages, turn, dir)
  assert.match(JSON.stringify(shown ?? messages), /Look at guests\.csv: it holds JSON and no table/)
})
