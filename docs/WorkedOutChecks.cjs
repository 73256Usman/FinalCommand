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
  check(/23,511\.11, not 23,684\.53/.test(w.correct(wrong[0][0])), 'The right number is shown')
  const long = '1 + '.repeat(3000) + '1 = 7'
  const at = Date.now()
  w.wrong(long + '\n' + '(('.repeat(3000) + '\n' + '1 '.repeat(8000))
  check(Date.now() - at < 1500, 'Long lines do not hold the answer back')

  // A similar name is not the thing that was asked for.
  check(truth.missingWords('who won the 1961 Figrial medal', 'The Fields Medal of 1962 was won by').includes('Figrial'), 'A name that no result shows')
  check(!truth.missingWords('When was the battle of Waterloo and who won it?', 'The Battle of Waterloo, 1815, was won by').length, 'A real name is left alone')
  const messages = [{ role: 'user', content: 'who was Tomas Quixvert' }, { role: 'assistant', tool_calls: [{ id: 'a', function: { name: 'research_web' } }] }, { role: 'tool', tool_call_id: 'a', content: '{"query": "Tomas Quixvert", "results": ["Tomas Edison"]}' }]
  truth.nameCheck(messages, 0, messages[0].content)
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
