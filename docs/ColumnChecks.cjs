'use strict'
// A number of the request that lands in another column of a table than the one it names. Seen with the real model in a table with twelve columns.
const test = require('node:test'), assert = require('node:assert/strict')
const { strayed, wanted } = require('../app/other-column.cjs')
const YEAR = `month,rent,food,phone,gym,power,water,internet,insurance,car,travel,other
February,1200,417,45,30,73,30,30,88,45,60,32
June,1200,385,45,30,65,30,30,88,45,60,40
August,1250,459,45,30,61,30,30,88,45,180,34
`
// The table with one line of it changed, as an edit does it.
const edit = (ask, from, to, table = YEAR, name = 'costs.csv') => { assert.equal(table.split(from).length, 2, 'once in the table: ' + from); return strayed(ask, name, table, table.replace(from, () => to)) }
const fine = (...x) => assert.equal(edit(...x), '', x[0] + ' ' + x[2])

test('The two wrong answers of the real model, each with the line that was wanted', () => {
  assert.equal(edit('Change the car in August to 60 in my costs.', 'August,1250,459,45,30,61,30,30,88,45,180,34', 'August,1250,459,45,30,61,30,30,88,45,60,34'),
    'In the row August of costs.csv this edit changes travel from 180 to 60, and the request speaks of car, which is 45 there. Nothing was changed. Now send this edit, which changes car from 45 to 60: old_string "August,1250,459,45,30,61,30,30,88,45,180,34" and new_string "August,1250,459,45,30,61,30,30,88,60,180,34". Only if the request wants travel changed, send the same edit again.')
  assert.match(edit('Set the travel in February to 90 in my costs.', '45,60,32', '45,60,90'), /changes other from 32 to 90, and the request speaks of travel, which is 60 there\. .* new_string "February,1200,417,45,30,73,30,30,88,45,90,32"\. Only if the request wants other changed/)
})
test('A cell that was empty has a line as well', () => {
  assert.match(edit('Set the car in May to 60 in my costs.', 'May,,30', 'May,,60', 'month,car,gym\nMay,,30\nJune,45,31\n'), /speaks of car, which is empty there\. Nothing was changed\. Now send this edit, which changes car from nothing to 60: old_string "May,,30" and new_string "May,60,30"\./)
})
test('A finished line is only given for the row that the request names', () => {
  const given = (...x) => { const said = edit(...x); assert.match(said, /^In the row .* Nothing was changed\. (?:Now send this edit|The columns are)/, x[0]); return /Now send this edit/.test(said) }, days = 'day,car,gym\n2026-08-03,45,30\n2026-08-04,50,31\n', dates = 'day,car,gym\nMay 3,45,4\nMay 4,50,31\n'
  const weeks = 'name,week,car,gym\nOmar,12,45,30\nOmar,13,50,31\nLena,13,55,32\n', two = 'client,car,gym\nPriya Shah,45,30\nPriya Rao,50,31\n', flats = 'flat,car,gym\n12,45,30\n13,50,31\n'
  for (const [ask, from, to, table, want] of [
    // The model took August for June, or nobody has said which row it is.
    ['Set the car in June to 50 in my costs.', '45,180,34', '45,50,34', YEAR, false], ['Set the car to 50 in my costs.', '45,180,34', '45,50,34', YEAR, false], ['Set the car in August to 50.', '45,180,34', '45,50,34', YEAR, true], ['And the car in Aug to 50.', '45,180,34', '45,50,34', YEAR, true],
    // The names of these rows have a part in common.
    ['Set the car on August 4 to 60.', '50,31', '50,60', days, true], ['Set the car on August 4 to 60.', '45,30', '45,60', days, false], ['Set the car on 2026-08-04 to 60.', '45,30', '45,60', days, false], ['Set the car on May 4 to 60.', '50,31', '50,60', dates, true], ['Set the car on May 4 to 60.', '45,4', '45,60', dates, false],
    ["Set Omar's car in week 13 to 60.", '50,31', '50,60', weeks, true], ["Set Omar's car in week 13 to 60.", '45,30', '45,60', weeks, false], ["Set Omar's car in week 13 to 60.", '55,32', '55,60', weeks, false], ["Set Priya's car to 60.", '50,31', '50,60', two, false],
    // The new number is no name of a row.
    ['Set the car of flat 12 to 13.', '45,30', '45,13', flats, true],
    // There is only this one.
    ['Set the car to 60.', '45,30', '45,60', 'month,car,gym\nMay,45,30\n', true]]) assert.equal(given(ask, from, to, table), want, ask + ' ' + to)
})
test('The number goes into one more row', () => {
  // Seen with the real model: August was right already, and then February got the same number.
  const done = YEAR.replace('88,45,180', '88,60,180'), february = ['February,1200,417,45,30,73,30,30,88,45', 'February,1200,417,45,30,73,30,30,88,60']
  assert.equal(edit('Change the car in August to 60 in my costs.', ...february, done),
    'In the row February of costs.csv this edit changes car from 45 to 60, and the request speaks of the row "August,1250,459,45,30,61,30,30,88,60,180,34", where car is 60 already. The row February was not changed. Only if the request wants it changed as well, send the same edit again.')
  for (const ask of ['Change the car in August from 45 to 60.', 'Correct the car in August, it is 60 and not 45.', 'My car was 60 in Aug.']) assert.match(edit(ask, ...february, done), /the row "August,1250,.*,34", where car is 60 already\. /, ask)
  assert.match(edit('The car in week 12 was 60.', '13,45', '13,60', 'week,car,gym\n12,60,30\n13,45,30\n'), /the row "12,60,30", where car is 60 already\. /)
  // Of two numbers only this one is there twice.
  assert.match(edit('Set the gym to 35, the phone to 50 in June.', '417,45,30', '417,50,35', YEAR.replace('June,1200,385,45,30', 'June,1200,385,45,35')), /changes gym from 30 to 35, .* where gym is 35 already\. /)
  // Both rows in one step: then August has its number not yet.
  assert.match(strayed('Set the car in August to 60.', 'costs.csv', YEAR, done.replace(...february)), /^In the row February of costs\.csv this edit changes car from 45 to 60, and the request speaks of the row "August,1250,.*,45,180,34"\. Nothing was changed\. Only if the request wants the row February changed, send the same edit again\.$/)
  // August waits for its number still, or has another one.
  for (const ask of ['Change the car in August to 60.', 'Raise the car in August by 45.']) fine(ask, ...february)
  // A slip in another row is taken back.
  fine('Change the car in August to 60.', ...[...february].reverse(), done.replace(...february))
  // More rows than this one can be meant.
  for (const ask of ['Set the car to 60 in August and in the new month.', 'Set the car to 60 in the months up to August.', 'The car is 60, August too.', 'Set all cars to 60, August is paid.', 'Set the car from August on to 60.', 'Set the car from 12 August on to 60.', 'Set the car from 1st of August on to 60.', 'Set the car to 60 like in August.',
    'Set the car to 60 but not in August.', 'The car is 60 since August.', "Set the car to 60, don't touch August."]) fine(ask, ...february, done)
  // The request says something of this row that it does not say of the other one, or two rows fit as well.
  const shifts = 'name,week,car,gym\nOmar,12,45,30\nLena Miller,13,60,30\nBen,13,60,30\n'
  for (const ask of ['Set the car in week 12 to 60 for Lena Miller.', 'Set the car to 60 for Lena, Ben.']) fine(ask, 'Omar,12,45,30', 'Omar,12,60,30', shifts)
})
test('A request with a word that is not known here', () => {
  // The real model does not send a change again that was turned down, also when it was right. The TV is the television and no kitchen table, and the dog food is for the pets.
  const shop = 'item,price,stock\nTelevision,300,5\nKitchen table,150,3\n', costs = 'month,food,pets,car,fuel\nMay,400,30,45,50\nJune,380,30,45,55\n'
  fine('Set the stock of the TV for the kitchen to 3.', 'Television,300,5', 'Television,300,3', shop)
  fine('Change the dog food in May to 40.', '400,30', '400,40', costs); fine('Set the petrol for the car in May to 60.', '45,50', '45,60', costs); fine('The PC for the car in May was 60.', '45,50', '45,60', costs)
  fine('From 2026-08-04 on set the car to 60.', '45,30', '60,30', 'day,car,gym\n2026-08-04,60,31\n2026-08-05,45,30\n')
  fine('Setze das Auto im Mai auf 60.', 'Mai,45,30', 'Mai,45,60', 'Monat,Auto,Strom\nMai,45,30\nJuni,45,30\n')
  // Known are the headings, the rows, the file, the months and the small words of such a request.
  for (const ask of ['Hey, can you please change the car in August to 60 in my costs?', "Okay, August's car should be 60 euros now.", 'Update my costs: the car payment for the month of August is wrong, it was 60.', 'Actually I need the number for the car in August to be 60.', 'Correct this please, the car in August was 60.']) assert.match(edit(ask, '45,180,34', '45,60,34'), /the request speaks of car/, ask)
  assert.match(edit('Set the car on August 4 to 60.', '50,31', '50,60', 'day,car,gym\n2026-08-03,45,30\n2026-08-04,50,31\n'), /the request speaks of car/)
  assert.match(edit('Set the stock of the television in my shop to 9.', 'Television,300,5', 'Television,9,5', shop, 'shop.csv'), /the request speaks of stock/)
})
test('The right edit passes, in whatever words it is asked for', () => {
  for (const ask of ['Change the car in August to 60 in my costs.', 'My car was 60 in August.', 'Correct the car in August from 45 to 60.', 'August, car: 60', 'Set the cars in August to 60.0']) fine(ask, '88,45,180', '88,60,180')
  fine('Raise the car in August by 15.', '88,45,180', '88,60,180')
  fine('Set the gym and the phone in June to 35.', 'June,1200,385,45,30', 'June,1200,385,35,35')
  fine('Set the gym in June to 35 and the phone to 50.', 'June,1200,385,45,30', 'June,1200,385,50,35')
})
test('A number that is worked out is left alone, wherever it goes', () => { fine('Raise the car in August by 15.', '88,45,180', '88,45,15'); fine('Raise the car in August by 5 percent.', '45,180,34', '45,189,34'); fine('Double the car in August.', '45,180,34', '45,90,34') })
test('A second number that changes beside the right one', () => {
  assert.match(edit('Set the gym in June to 35.', 'June,1200,385,45,30,65', 'June,1200,358,45,35,65'), /changes food from 385 to 358, and the request speaks of gym, which is 30 there\. .* new_string "June,1200,385,45,35,65,/)
  // With more to do than that one number it may be meant.
  for (const ask of ['Set the gym in June to 35 and lower the cost by 27.', 'Set the gym in June to 35. The payment was 358.', 'Set the gym in June to 35 and correct the row.']) fine(ask, 'June,1200,385,45,30,65', 'June,1200,358,45,35,65')
})
test('The number is found behind the name of its column', () => {
  const head = ['month', 'rent', 'food_eur', 'Car insurance', 'Taxes (USD)', 'gym', 'Groceries', 'Water (flat 2)'], at = (ask) => [...wanted(ask, head)].map(([c, v]) => `${head[c]} ${v}`).join(', ')
  for (const [ask, want] of [['Set the rent in May to 1300', 'rent 1300'], ['Set the rent in May to $1,300.', 'rent 1300'], ['Change the food in May from 410 to 395.50.', 'food_eur 395.5'], ['Change the food in May to 395,50', 'food_eur 395.5'], ['The gyms were 35, the grocery 95 and the water 31', 'gym 35, Groceries 95, Water (flat 2) 31'], ['The car insurance is 92 now, and the tax 40.', 'Car insurance 92, Taxes (USD) 40'], ['Put 35 for the gym.', ''], ['The rent is too high. Set the gym to 35.', 'gym 35'], ['The car is 50 now', ''], ['What did I pay?', '']]) assert.equal(at(ask), want, ask)
  // A row can have a number in its name, and two columns can get one number.
  for (const [ask, want] of [['Set the rent in week 12 to 1300.', 'rent 1300'], ['Set the gym on May 3 to 35 and the rent on May 4 to 1300.', 'rent 1300, gym 35'], ['Set the gym in week 12 from 30 to 35.', 'gym 35'], ['Rent 1300 and gym 35 in week 12, please, and not 30 to 40.', 'rent 1300, gym 35'],
    ['Set the rent and the gym in week 12 to 35.', 'rent 35, gym 35'], ['The rent in May was 1300, and the gym went up to 35.', 'rent 1300, gym 35'],
    ['Set the gym in May to 35. Last year the gym was 28.', 'gym 35']]) assert.equal(at(ask), want, ask)
})
test('A row with a number in its name', () => {
  const weeks = 'week,car,gym,food\n11,45,30,80\n12,50,30,90\n13,45,35,85\n', days = 'day,car,gym,food\n2026-08-03,45,30,80\n2026-08-04,50,30,90\n', shifts = 'week,name,car,gym\n12,Priya,50,30\n12,Omar,45,30\n'
  assert.match(edit('Set the car in week 12 to 60.', '12,50,30', '12,50,60', weeks), /^In the row 12 of costs\.csv this edit changes gym from 30 to 60, and the request speaks of car, which is 50 there\. .* new_string "12,60,30,90"/)
  // The right number, and one more beside it. What stood there before is no second wish.
  for (const ask of ['Set the car on 2026-08-04 to 60.', 'Set the car on 2026-08-04 from 50 to 60.', 'The car on 2026-08-04 was 60, not 50.', 'The car on 2026-08-04 is 60 instead of 50.'])
    assert.match(edit(ask, '50,30,90', '60,30,60', days), /changes food from 90 to 60, and the request speaks of car, which is 50 there\. .* new_string "2026-08-04,60,30,90"/, ask)
  fine('Set the car on 2026-08-04 to 60, the others stay.', '50,30,90', '60,30,60', days)
  // Without a "to" the number of the week comes first. The first column has the names of the rows, whatever it is called.
  for (const [ask, table] of [['The car in week 12 was 60.', weeks], ['Set the car in the week of May 12 to 60.', weeks], ['The car of flat 12 was 60.', weeks.replace('week', 'flat')]])
    assert.match(edit(ask, '12,50,30', '12,50,60', table), /changes gym from 30 to 60, and the request speaks of car, which is 50 there\. .* new_string "12,60,30,90"/, ask)
  for (const ask of ['Set the car in week 12 to 60.', 'The car in week 12 was 60.', 'The car was 60 in week 12.']) fine(ask, '12,50,30', '12,60,30', weeks)
  // Two rows have this week, so it could be a wish. It has its number already.
  for (const [table, line] of [[shifts, '12,Omar,45'], [shifts.replace(/^(\w+),(\w+),/gm, '$2,$1,'), 'Omar,12,45']])
    assert.match(edit("Omar's car in week 12 was 60.", line + ',30', line + ',60', table), /changes gym from 30 to 60, and the request speaks of car, which is 45 there\. .* new_string "(?:12,Omar|Omar,12),60,30"/)
  // Orders may be numbers of orders, and here they are none.
  const sold = 'week,orders,returns\n11,15,4\n12,12,3\n13,12,5\n'
  assert.match(edit('The orders in week 12 were 40.', '12,12,3', '12,12,40', sold), /changes returns from 3 to 40, and the request speaks of orders, which is 12 there\. .* new_string "12,40,3"/)
  assert.match(edit('Set the returns in week 12 to 40.', '12,12,3', '12,40,3', sold), /changes orders from 12 to 40, and the request speaks of returns, which is 3 there\. .* new_string "12,12,40"/)
})
test('In a talk the request before it names the column', () => {
  const slip = (ask, on, to = '45,60,32', from = '45,60,34') => strayed(ask, 'costs.csv', YEAR.replace('60,32', '60,34'), YEAR.replace('60,32', '60,34').replace(from, to), on), was = 'How much was the car in February, according to my costs?'
  assert.match(slip('Set it to 50.', was, '45,50,34'), /^In the row February of costs\.csv this edit changes travel from 60 to 50, and the request speaks of car, which is 45 there\. .* new_string "February,1200,417,45,30,73,30,30,88,50,60,34"/)
  assert.equal(slip('Set it to 50.', '', '45,50,34'), '')
  assert.equal(slip('Set it to 50.', was, '50,60,34'), '')
  // A number of the last request is an old one, and a column that is named now goes first.
  assert.match(slip('No, make it 50.', 'Set the car in February to 40 in my costs.', '45,50,34'), /changes travel from 60 to 50, and the request speaks of car, which is 45 there/)
  assert.equal(slip('No, make it 50.', 'Set the car in February to 40 in my costs.', '50,60,34'), '')
  assert.match(slip('Now set the gym to 50.', was, '45,50,34'), /changes travel from 60 to 50, and the request speaks of gym, which is 30 there/)
  for (const before of ['What about the car in February?', 'Tell me what I paid for the car in February.', 'Show me the car in February, please.', 'Which number did the car have in February?']) assert.match(slip('Set it to 50.', before, '45,50,34'), /the request speaks of car, which is 45 there/, before)
  // "The dog food" may be the column pets, also when only the question before it said so.
  assert.equal(slip('Set it to 50.', 'How much was the dog car in February?', '45,50,34'), '')
})
test('Other marks between the cells, units and several rows', () => {
  const euro = 'Month;Rent;Power (EUR);Water\nMay;900;61;30\nJune;900;58;30\n', tabs = 'name\tbase_usd\tbonus_usd\nPriya\t5200\t300\nOmar\t4800\t250\n'
  assert.match(edit('Set the power in May to 65.', 'May;900;61;30', 'May;900;61;65', euro), /changes Water from 30 to 65, and the request speaks of Power \(EUR\), which is 61 there\. .* new_string "May;900;65;30"/)
  assert.match(edit("Set Priya's bonus to 400.", '5200\t300', '400\t300', tabs, 'pay.tsv'), /changes base_usd from 5200 to 400, and the request speaks of bonus_usd/)
  fine("Set Priya's bonus to 400.", '5200\t300', '5200\t400', tabs)
  // Several rows at once: the columns are named, and no single line can be given.
  const said = strayed('Set the gym to 35 in my costs.', 'costs.csv', YEAR, YEAR.replace('385,45,30,65,30,30', '385,45,30,65,35,30').replace('459,45,30,61,30,30', '459,45,30,61,35,30'))
  assert.match(said, /^In the row June of costs\.csv this edit changes water from 30 to 35, and the request speaks of gym, which is 30 there\. Nothing was changed\. The columns are month, rent, .*, other\. Only/)
  // Two columns are to get this number, and here it went into neither. Two lines are the same, so no edit can name one of them.
  assert.match(edit('Set the gym and the phone in June to 35.', '65,30,30', '65,35,30'), /changes water from 30 to 35, and the request speaks of phone and gym, which is 45 and 30 there\. Nothing was changed\. The columns are month/)
  assert.match(strayed('Set the gym on Monday to 35.', 'gym.csv', 'day,gym,pool\nMonday,30,20\nMonday,30,20\n', 'day,gym,pool\nMonday,30,35\nMonday,30,20\n'), /changes pool from 20 to 35, .* The columns are day, gym, pool\./)
  // Some programs begin a file with a sign that nobody sees.
  assert.match(strayed('Set the car in August to 60.', 'costs.csv', '\uFEFF' + YEAR, YEAR.replace('180,34', '60,34')), /changes travel from 180 to 60/)
  // A mark in quotes belongs to the text, and such a line is not given either.
  const quoted = 'item,price,stock\n"Lamp, small",20,7\nChair,35,4\n'
  assert.match(edit('Set the stock of the lamp to 9.', '20,7', '9,7', quoted, 'shop.csv'), /^In the row Lamp, small of shop\.csv this edit changes price from 20 to 9, .* The columns are item, price, stock\./)
})
test('What the request speaks of in other words is no slip', () => {
  const week = 'employee,mon,tue,hours\nPriya,6,7,40\nOmar,8,8,38\n', shop = 'item,quantity,price\napples,3,2\npears,4,5\n', bills = 'invoice,client,amount\n1003,Priya,400\n1004,Omar,650\n', cash = 'month,food,gym,total\nMay,400,30,430\nJune,380,30,410\n', sold = 'month,orders,returns\nMay,12,3\nJune,15,4\nJuly,12,5\n', extra = 'month,car,TV,note\nMay,45,20,\nJune,45,20,new car\n'
  fine('Set the hours for Monday to 8 for Priya.', 'Priya,6', 'Priya,8', week)
  fine('Set the amount of apples to 5 at this price.', 'apples,3', 'apples,5', shop)
  fine("Set Priya's invoice to 500.", 'Priya,400', 'Priya,500', bills)
  // Orders may be numbers of orders, and here two months have the same.
  assert.match(edit('Set the orders in May to 40.', '12,3', '12,40', sold), /changes returns from 3 to 40, and the request speaks of orders, which is 12 there/)
  fine('Set the TV in May to 30.', '45,20,\n', '45,30,\n', extra)
  fine('Set the car in May to 60.', '45,20,\n', '60,20,was 45\n', extra)
  fine('Set the gym in May to 35.', '30,430', '35,435', cash)
  // "S" is a size, and no short word for "set" or "shirt".
  assert.match(edit('Set the price of the shirt to 20.', 'shirt,4', 'shirt,20', 'item,S,M,price\nshirt,4,7,15\n'), /changes S from 4 to 20, and the request speaks of price, which is 15 there\. .* new_string "shirt,4,7,20"/)
  // The total was worked out from the wrong column, so no line is given.
  assert.match(edit('Set the gym in May to 35.', '400,30,430', '35,30,65', cash), /changes food from 400 to 35, .* The columns are month, food, gym, total\./)
  // The gym has its number already, so there is no line to give.
  assert.match(edit('Set the gym in May to 30.', 'May,400,30', 'May,30,30', cash), /changes food from 400 to 30, and the request speaks of gym, which is 30 there\. Nothing was changed\. The columns are month/)
})
test('Of a part of a table no row is taken for the names of its columns', () => {
  const view = (lines, from, end) => {
    const body = { messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'How much was the gym on May 3?' }, { role: 'assistant', content: '', tool_calls: [{ id: 'r1', type: 'function', function: { name: 'read', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'r1', content: `<path>C:/work/gym.csv</path>\n<type>file</type>\n<content>\n${lines.map((l, i) => `${i + from}: ${l}`).join('\n')}\n\n(${end})\n</content>` }] }
    require('../app/project-evidence.cjs').label(body, { journal: { question: 'How much was the gym on May 3?' } })
    return body.messages[3].content
  }
  assert.match(view(['day,gym', 'May 3,30', 'May 4,31'], 1, 'End of file - total 3 lines'), /"day":"May 3","gym":"30"/)
  for (const [lines, from, end] of [[['May 3,30', 'May 4,31'], 201, 'Showing lines 201-202 of 204. Use offset=203 to continue.'], [['day,gym', 'May 3,30'], 1, 'Showing lines 1-2 of 204. Use offset=3 to continue.']]) {
    const said = view(lines, from, end)
    assert.ok(!said.includes('dataRows') && said.includes(end) && said.includes('May 3,30'), said)
  }
})
test('Everything else is not the matter of this check', () => {
  fine('Set the car in August to 60.', 'August,1250', '2026-08,1250')
  fine('Set the car in August to 60.', 'other\n', 'others\n')
  for (const table of [YEAR, YEAR.trim()]) fine('Write the new month July into my costs, the car was 60.', 'August', 'July,1250,401,45,30,60,30,30,88,60,0,29\nAugust', table)
  fine('Set the car in August to 60.', '180,34', '180')
  fine('Set the car in August to 60.', '180,34', 'sixty,34')
  assert.equal(strayed('Set the car to 60.', 'costs.csv', YEAR, YEAR), '')
  assert.equal(strayed('Set the car to 60.', 'notes.csv', 'The car is old.\nIt was 45.\n', 'The car is old.\nIt was 60.\n'), '')
})
