'use strict'
// Calculations: the app does the arithmetic, written sums are recalculated, a required tool call cannot run on.
const assert = require('node:assert/strict')
const w = require('../app/worked-out.cjs')
const truth = require('../app/truth.cjs')
const { gate } = require('../app/tool-gate.cjs')
let count = 0
const check = (ok, text) => (assert.ok(ok, text), count++)
async function run() {
  // Steps with names, dates and functions
  const rows = w.work('fee = 1200 * 3/100\ntotal = 1200 + fee', 'a fee of 3% on 1200')
  check(rows.length === 2 && rows[1].value === '1236', 'Later steps use earlier ones')
  check(w.show(w.evaluate('add_days(2026-02-10, 45)')) === '2026-03-27', 'A date after some days')
  check(w.show(w.evaluate('(1/2)^25')) === '2.98023e-8' && w.show(w.evaluate('0.0004 * 3')) === '0.0012' && w.show(0) === '0', 'A tiny result is not zero')
  check(w.evaluate('days(2024-02-28, 2024-03-01)') === 2, 'A leap year')
  check(w.evaluate('2^3^2') === 512 && w.evaluate('-2^2') === -4 && w.evaluate('(1+2)*3-4/2') === 7, 'The order of operations')
  check(!w.work('total = 1200 * 4711', 'what do 1200 pieces cost'), 'A made up number is refused')
  check(!w.work('total = price * 3', '3 pieces'), 'A missing number is refused')
  for (const bad of ['2 +', '(3', '5 / 0', 'process.exit(1)', 'constructor(1)', '3 $ 4']) assert.throws(() => w.evaluate(bad), undefined, bad)
  count++
  for (const q of ['7 people share 91.20, what does each pay', 'convert 12 miles to km', 'how many days between 2026-01-02 and 2026-04-05']) check(w.needed(q), q)
  for (const q of ['hello', 'who wrote faust', 'open C:\\data\\2024\\5.txt', 'fix the bug in my code']) check(!w.needed(q), q)

  // Written sums. Rounded inputs and other notations are no mistakes.
  const wrong = [['7 × 107 × $31.39 = **$23,684.53**'], ['A = 5000 × (1 + 0.043)^6 ≈ 6,512.10 euros', '5000 at 4.3% for 6 years'], ['| Total | 12 * 40 = 490 |'], ['$45 + 12.5 = 58.5$'], ['Sum: 1,200 + 3,450 - 200 = 4,540']]
  for (const [s, asked] of wrong) check(w.wrong(s, asked).length === 1, 'Found: ' + s)
  const right = ['45,192 × 4,276 = 193,240,992', '((18432 - 17963) / 17963) × 100 = 2.61\\%', '6.06 × 12 = 72.77', '1/3 = 0.33', '3/4 = 75%', '2024-2025 = 1 season', '1.234,50 + 2 = 1.236,50', '10 / 3 = 3.33 and 2 * 3 = 6', '2 + 2 = 5 is wrong', 'v = 3 * 4 = 12', '98,765 * 4 = 395,000', '(1635 + 72) × 72 = 1707 × 72 = **122,904**', '1.05^10 = 1.6289', '20% + 5% = 25%', '```\n1 + 1 = 3\n```', 'if a == 3: b = 4', '\\frac{1}{2} = 0.5', '12/05/2024 = Monday']
  for (const s of right) check(!w.wrong(s).length, 'No alarm: ' + s)
  // What stands beside the result belongs to it, and a percentage is a share of the number before it.
  for (const s of ['$200 + 10% = $220', '$50 – 20% = $40', '(100 + 10%) * 2 = 220', '100 + 20% - 10% = 108', '11/4 = 2 3/4', '11/4 = 2¾', '23 / 4 = 5 remainder 3', '19 ÷ 5 = 3 R 4', '17 / 5 = 3, with a remainder of 2', '9:30 + 2 = 11:30', '22:00 + 8 = 06:00', '3**2 + 4**2 = 25',
    '1,200 x 1,000 = 1.2 million', '1,200 x 1,000 = 1.2M', '4000 × 3000 = 12 megapixels', '20 * 150 = 3 km', '100 / 60 = 1 hour 40 minutes', '3 × 45 = 2 hours and 15 minutes', '90 * 2 = 3 hours', '2^64 = 1.8e19', '1920 × 1080 = 1080p', '101 + 11 = 1000 in binary', '1.200 + 300 = 1.500 kroner', '1.500 / 3 = 500 euros', '750 + 750 = 1 500 kr', '90-100 = 4.0\n80-89 = 3.0', '85 + 20% + 5% = 106.25', '85 + 20% + 5% = 107.1', '17 / 3 = 5 full boxes'])
    check(!w.wrong(s).length, 'No alarm: ' + s)
  for (const s of ['12 * 12 = 154', 'Total: 12 * 12 = 154', '3 * 45 = 125 euros', '$200 + 10% = $210', '12 * 12 = 1 euro', '1.5 * 3 = 5.5 km', '23 / 4 = 7 remainder 3', '2**5 = 34', '5 * 3 = 0 euros']) check(w.wrong(s).length === 1, 'Still found: ' + s)
  check(/200 \+ 10% = 220, not 210/.test(w.correct('200 + 10% = 210')) && !/= 0,/.test(w.correct('1/1000 = 0.01')), 'The note itself is right')
  check(/23,511\.11, not 23,684\.53/.test(w.correct(wrong[0][0])), 'The right number is shown')
  for (const s of ['The ticket is weak (0x17 = 23, RC4).', '| 0x50 = 80 | HTTP |', 'Key check:\n105 ^ 35 = 74', '0x69 ^ 0x23 = 0x4A', '0x10 + 1 = 17']) check(!w.wrong(s).length, 'No alarm: ' + s)
  check(w.wrong('0x10 + 1 = 18').length === 1 && w.wrong('2^10 = 1034').length === 1 && w.wrong('5 x 17 = 23').length === 1, 'Real mistakes are still found')
  // A root sign or a small base in front belongs to the sum. Read without it, a right line was "recalculated" to a wrong number.
  for (const s of ['√16 + 1 = 5', '∛27 + 1 = 4', '√9 * 2 = 6', '√(16) + 1 = 5', 'c = √(3^2 + 4^2) = 5', 'Area = √3 / 4 * 6^2 = 15.59', '10 - √16 * 2 = 2', 'log₂8 + 1 = 4', 'x = 5 ± 3 + 1 = 9']) check(!w.wrong(s).length && !w.correct(s), 'No alarm: ' + s)
  check(w.wrong('16 + 1 = 5').length === 1 && w.wrong('Total: 9 * 2 = 6').length === 1 && w.wrong('2 + 16 * 2 = 2').length === 1, 'The same sums without a root are still found')
  // A percent sign belongs to the result, also behind a space, in front of a bracket and in a chain. Seen on a real PC below "7.6% ÷ 12 = 0.6333% (0.006333)": "Recalculated: 7.6% / 12 = 0.0063, not 0.6333."
  for (const s of ['7.6% ÷ 12 = 0.6333% (0.006333)', '12 / 48 = 25 %', '12 / 48 = 25 % (a quarter)', '12 / 48 = **25%**(a quarter)', '10% * 3 = 30% + 5% = 35%', '20% * 5 = 100% / 2 = 50%', '12 / 48 = 25% - 30%', '12 / 48 = 250 ‰', '5 + 5 = 11 (in base 9)', '10 * 3 = 60 / 2 = 30', '2 * 8 = 4^2', '2 * 5 = 5 + 5', '2 * 5 = 12 - 2', '6 * 10 = 1:00']) check(!w.correct(s), 'No alarm: ' + s)
  // And the number that the app gives is the right one. Below "(5 / 20) × 100 = 26%" it was 2,500%, and below "20% + 5% = 35%" it was 0.25%.
  for (const [s, right] of [['(5 / 20) × 100 = 26%', '25%'], ['5 / 20 * 100 = 26 % (a quarter)', '25 %'], ['12 / 48 = 26% (a quarter)', '25%'], ['12 / 48 = 1%', '25%'], ['1 / 3 = 3%', '33.33%'], ['20% + 5% = 35%', '25%'], ['7.6% / 12 = 0.7%', '0.63%'], ['7.6 / 12 = 0.7%', '0.63%'], ['25 + 10 = 36%', '35%'], ['(3 / 200) * 100 = 15%', '1.5%'], ['100 * 3 / 200 = 15%', '1.5%'], ['(80 - 100) / 100 = 20%', '-20%'], ['12 × 12 = 154, sir', '144'], ['1 / 1000 = 0.01', '0.001'], ['1 / 8 = 0.126', '0.125'], ['1 / 16 = 0.0635', '0.0625'], ['1000 * 1500 = 1,600,000', '1,500,000']])
    check(w.correct(s) === `\n\n> **Recalculated:** ${s.split(' = ')[0].replace('*', '×').replace('*', '×')} = ${right}, not ${/-?\d[\d.,]*(?<!,)(?: ?%)?/.exec(s.split(' = ')[1])[0]}. Results that build on this number change too.`, 'The right number: ' + w.correct(s))
  // What the app itself has added up is right. Where the amounts in front of it make another sum, one of them was left out, and the sum is not put in doubt.
  const line = 'x\nAdded up by the app, all 12 rows: amount 1,454.90. By category: groceries 203.40 (November 86.40, December 117), fuel 1251.50.\n\n98 of them', with_ = (s, ...more) => w.correct(s, '', [{ role: 'user', content: 'x' }, { role: 'assistant', content: null }, ...more, { role: 'tool', content: line }])
  const sure = (n, is) => `\n\n> **Added up by the app:** ${n} is a sum from your table. ${is}, so these are not the right amounts for it.`, off = (is, n) => `\n\n> **Recalculated:** ${is}, not ${n}. Results that build on this number change too.`
  for (const [s, want] of [['In December: $40 + $30 = **$117**', sure('117', '40 + 30 = 70')], ['40 + 47 + 50 = 117.00', sure('117.00', '40 + 47 + 50 = 137')], ['700 + 700 = 1,454.90', sure('1,454.90', '700 + 700 = 1,400')], ['40 + 30 = 118', off('40 + 30 = 70', '118')], ['40 + 30 = 117%', off('40 + 30 = 70%', '117%')], ['5 + 5 = 12', off('5 + 5 = 10', '12')], ['49 + 50 = 98.5', off('49 + 50 = 99', '98.5')], ['40 + 30 = 98', off('40 + 30 = 70', '98')],
    ['40 + 30 = 117\n10 + 10 = 21', off('10 + 10 = 20', '21') + sure('117', '40 + 30 = 70')], ['40 + 47 + 30 = 117', '']]) check(with_(s) === want, s + with_(s))
  const few = [{ role: 'tool', content: 'Added up by the app for this question, groceries: 203.40 (6 rows: Lidl 141.15, Aldi 62.25).' }], empty = [{ role: 'tool', content: 'Added up by the app: nothing.' }]
  check(w.correct('1 + 1 = 6', '', few) === off('1 + 1 = 2', '6') && w.correct('1 + 1 = 62.25', '', few) === sure('62.25', '1 + 1 = 2') && w.correct('40 + 30 = 117%', '', empty) === off('40 + 30 = 70%', '117%'), 'How many rows there were is no sum')
  const five = w.correct(Array.from({ length: 5 }, (_, i) => `${i} + 10 = 25`).join('\n')); check(five.match(/, not 25/g).length === 4, 'Four at most: ' + five)
  check(w.correct('1 + 1 = 3\n2 + 2 = 5') === '\n\n> **Recalculated:** 1 + 1 = 2, not 3. 2 + 2 = 4, not 5. Results that build on these numbers change too.', 'Two of them')
  check(w.correct('40 + 30 = 117', '') === off('40 + 30 = 70', '117') && w.correct('40 + 30 = 117', '', [{ role: 'user', content: [{ type: 'image_url' }, { type: 'text', text: line }] }]) === sure('117', '40 + 30 = 70'), 'Without that line, and with it beside a picture')
  const shops = (n) => `Total: ${n}\n\n| Shop | Amount |\n| --- | --- |\n| Lidl | 1,300.00 |\n| Aldi | 150.40 |\n`
  check(with_(shops('1,454.90')) === sure('1,454.90', 'The amounts under "Amount" in the table add up to 1,450.40') && with_(shops('1,452.90')) === '\n\n> **Recalculated:** The amounts under "Amount" in the table add up to 1,450.40, not 1,452.90.', 'Also above a table: ' + with_(shops('1,454.90')))
  const bold = (n) => `| Shop | **Amount** |\n| --- | --- |\n| Lidl | 1,300.00 |\n| Aldi | 150.40 |\n| **Total** | **${n}** |\n`
  check(!w.correct(shops('1,450.40')) && !w.correct(bold('1,450.40')) && w.correct(bold('1,452.90')) === '\n\n> **Recalculated:** The amounts under "Amount" in the table add up to 1,450.40, not 1,452.90.', 'And in its last row: ' + w.correct(bold('1,452.90')))
  const long = '1 + '.repeat(3000) + '1 = 7'
  const at = Date.now()
  w.wrong(long + '\n' + '(('.repeat(3000) + '\n' + '1 '.repeat(8000))
  check(Date.now() - at < 1500, 'Long lines do not hold the answer back')

  // A similar name is not the thing that was asked for.
  check(truth.missingWords('who won the 1961 Figrial medal', 'The Fields Medal of 1962 was won by').includes('Figrial'), 'A name that no result shows')
  check(!truth.missingWords('When was the battle of Waterloo and who won it?', 'The Battle of Waterloo, 1815, was won by').length, 'A real name is left alone')
  const messages = [{ role: 'user', content: 'who was Tomas Quixvert' }, { role: 'assistant', tool_calls: [{ id: 'a', function: { name: 'research_web' } }] }, { role: 'tool', tool_call_id: 'a', content: '{"query": "Tomas Quixvert", "results": ["Tomas Edison"]}' }]
  await truth.nameCheck(messages, 0, messages[0].content)
  check(/"Quixvert" appears in none/.test(messages[2].content), 'The search words themselves prove nothing')

  // A step that needs a tool: an endless answer is cut and the call is asked for again.
  const tools = [{ type: 'function', function: { name: 'read', parameters: { type: 'object', properties: { file_path: { type: 'string' } }, required: ['file_path'] } } }]
  let sent = 0
  async function* endless() {
    for (; sent < 5000; sent++) yield 'data: ' + JSON.stringify({ id: 'x', choices: [{ index: 0, delta: { content: 'made up ' } }] }) + '\n\n'
  }
  const call = { id: 'call_1', type: 'function', function: { name: 'read', arguments: '{"file_path":"a.txt"}' } }
  const collect = async (options) => { let out = ''; sent = 0; for await (const p of gate(endless(), { tools, required: true, current: () => true, ...options })) out += p; return out }
  const good = await collect({ insist: async () => ({ choices: [{ message: { tool_calls: [call] } }] }) })
  check(sent < 100, 'Stopped after a few words, not after ' + sent)
  check(good.includes('"file_path') && good.includes('tool_calls') && !good.includes('made up'), 'The call runs and the made up answer is never shown')
  const none = await collect({ insist: async () => undefined })
  check(sent < 100 && /was not completed/.test(none) && !none.includes('made up'), 'Without a call it says so')
  console.log(count + ' worked out checks passed.')
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
