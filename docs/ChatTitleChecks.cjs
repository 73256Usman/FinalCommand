'use strict'
// Names of chats: general rules on made-up first messages, not a list of wanted titles.
const assert = require('node:assert/strict')
const { nameOf } = require('../app/chat-title.cjs')
const jobs = ['sort the invoices by date', 'compare both contracts and list the changes', 'translate the letter to french', 'build a small game about ants', 'explain how tides work']
const openings = ['', 'please ', 'hey, can you please ', 'ok so could u ', 'i want you to ', 'Hello there! I need to ', 'In the folder march26 are the files of the month. ', 'inside the project folder there is a file sales.xlsx. ', 'also just ']
// Things that are told first do not become the name, whatever they are about.
const told = ['in the folder trip77 are photos of 5 people ', 'I have a file called depot.pdf in my downloads ', 'there is a big spreadsheet from the garage, ', 'my cousin sent me these papers. ', 'you know the list in this project? ']
for (const t of told) for (const job of jobs.filter((j) => !/^explain/.test(j)))
  assert.equal(nameOf(t + (/[,.?] $/.test(t) ? '' : 'can you ') + job).toLowerCase(), nameOf(job).toLowerCase(), t + job)
console.log('PASS what is told first does not become the name')
for (const job of jobs) {
  const plain = nameOf(job)
  assert.ok(plain.length >= 12 && plain[0] === job[0].toUpperCase(), plain)
  for (const o of openings) assert.equal(nameOf(o + job), plain, 'the way of asking does not change the name: ' + o + job)
}
for (const s of ['hi', 'Hello there', 'fix', 'ok', '1. Read a.md\n2. Write b', 'x '.repeat(400), 'a'.repeat(300), '```js\nx\n```', '数据分析报告', '....', 'C:\\a b\\c d\\budget.xlsx which month is highest']) {
  const n = nameOf(s)
  assert.ok([...n].length <= 44, 'never too long: ' + n)
  assert.ok(!/\s$|[,;:]$|^\s/.test(n), 'clean ends: ' + n)
  if (/[\p{L}]{2}/u.test(s) && !s.startsWith('`')) assert.ok(n.length > 1, 'never empty for real words: ' + s.slice(0, 20))
}
for (const [s, n] of [['12 * 12 to 2 decimals', '12 × 12 to 2 decimals'], ['what is 2**10', 'What is 2^10'], ['15% * 240', '15% × 240'], ['Compare **2024**-**2025** revenue', 'Compare 2024-2025 revenue'], ['Find 4*-5* hotels in Rome', 'Find 4-5 hotels in Rome'], ['Summarize **Chapter 3**(pages 40-60)', 'Summarize Chapter 3(pages 40-60)'], ['what is 2 * (3 + 4)', 'What is 2 × (3 + 4)'], ['explain chapter 3 **4 rules** of chess', 'Explain chapter 3 4 rules of chess']]) assert.equal(nameOf(s), n, 'a sum keeps its sign, Markdown goes')
assert.ok(!/[\\:]/.test(nameOf('look at C:\\a b\\c d\\budget.xlsx and tell me the highest month')), 'no long path in a name')
assert.ok(!/\b(?:the|of|to|and|with)$/i.test(nameOf('write a very detailed report about the history and the future of trains')), 'no hanging small word')
assert.equal(nameOf(''), '')
assert.equal(nameOf(null), '')
assert.equal(nameOf('iPhone sales by year')[0], 'i', 'a name with its own capitals stays')
// The dot of a short form ends no sentence, and a first sentence that says almost nothing brings the next one along, whole.
for (const s of ['Compare iPhone 16 vs. Pixel 9 cameras', 'U.S. inflation rate in 2025 vs. 2024', 'Explain e.g. how DNS works']) assert.equal(nameOf(s), s, 'a short form is no end')
assert.equal(nameOf('Dr. Smith said my results are fine. What does LDL mean?'), 'Dr. Smith said my results are fine', 'no half of the next sentence')
assert.equal(nameOf('Thanks a lot! Now make the table wider. And blue'), 'Thanks a lot! Now make the table wider')
assert.equal(nameOf('sort the invoices by date. Then mail them'), 'Sort the invoices by date', 'a real end still ends the name')
assert.equal(nameOf('my wifi keeps dropping every 5 min. any idea why?'), 'My wifi keeps dropping every 5 min')
assert.equal(nameOf("what's the capital of peru"), "What's the capital of peru", 'a word with an apostrophe gets its capital')
assert.equal(nameOf('it’s not printing anymore')[0], 'I')
const t = Date.now()
nameOf('in the folder x are ' + 'word. word '.repeat(40000))
assert.ok(Date.now() - t < 400, 'a very long first message is quick')
console.log('PASS ChatTitleChecks')
