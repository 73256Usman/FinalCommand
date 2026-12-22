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
assert.ok(!/[\\:]/.test(nameOf('look at C:\\a b\\c d\\budget.xlsx and tell me the highest month')), 'no long path in a name')
assert.ok(!/\b(?:the|of|to|and|with)$/i.test(nameOf('write a very detailed report about the history and the future of trains')), 'no hanging small word')
assert.equal(nameOf(''), '')
assert.equal(nameOf(null), '')
assert.equal(nameOf('iPhone sales by year')[0], 'i', 'a name with its own capitals stays')
const t = Date.now()
nameOf('in the folder x are ' + 'word. word '.repeat(40000))
assert.ok(Date.now() - t < 400, 'a very long first message is quick')
console.log('PASS ChatTitleChecks')
