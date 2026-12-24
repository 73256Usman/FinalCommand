'use strict'
// "What time is it" is answered from the clock of this PC, in the time of the person.
const test = require('node:test'), assert = require('node:assert/strict')
const { answer, day } = require('../app/clock.cjs')
const { prepare } = require('../app/truth.cjs')
const at = new Date('2026-12-23T07:59:32Z'), ny = (s) => answer(s, at, 'America/New_York')
test('The local time is given in many wordings and languages', () => {
  for (const s of ['what time is it right now', 'whats the time', 'time?', 'can you tell me what time it is please', 'do u know what time it is', 'what is the date today', 'what day is it', 'what year is it', "today's date", 'what time zone am i in', 'wie spät ist es', '¿qué hora es?', 'quelle heure est-il ?', 'hva er klokka'])
    assert.match(ny(s), /shows 0?2:59.*23 December 2026 \(Eastern Standard Time, UTC-05:00\).*not UTC/, s)
  assert.match(answer('what day is it', at, 'Pacific/Honolulu'), /Tuesday, 22 December/)
})
test('Another place gets its own time', () => {
  for (const [s, want] of [['time in tokyo right now', /In tokyo it is 0?(?:4|16):59/], ['what time is it in Norway', /UTC\+01:00/], ['what time is it in pakistan right now', /UTC\+05:00/], ['what time is it in india', /UTC\+05:30/], ['what is the time in the UK', /UTC\+00:00/], ['what time is it in the us', /New York.*Chicago.*Denver.*Los Angeles/], ['what time is it in islamabad', /no time zone stored under the name islamabad/],
    ['what time is it in San Juan?', /Puerto Rico 0?3:59 .*San Juan 0?4:59/], ['what time is it in georgia', /New York 0?2:59 .*Tbilisi 11:59/], ['what time is it in Córdoba', /Madrid 0?8:59 .*Cordoba 0?4:59/], ['time in petersburg now', /no time zone stored under the name petersburg/]]) assert.match(ny(s), want, s)
  assert.match(answer('what time is it in new york', new Date('2026-07-01T12:00:00Z'), 'Asia/Tokyo'), /In new york it is 0?8:00/, 'Summer time counts')
})
test('Everything else stays a normal request', () => {
  for (const s of ['what time is the meeting', 'what is the date format in iso', 'what time does the store close today', 'time complexity of quicksort', 'what day is christmas', 'set the time on my pc', 'day trading tips', 'what is the time limit', 'rename files by date', 'what is a time zone', 'what is the date in report.pdf', 'what is the date in the letter', 'convert 1700000000 to utc', 'write a script that prints the current time', 'how long until 5pm'])
    assert.equal(ny(s), '', s)
})
test('The request goes out with the clock, without a tool that it must use', async () => {
  for (const mode of ['work', 'chat']) {
    const ask = 'what time is it right now', body = { messages: [{ role: 'system', content: 'x' }, { role: 'user', content: ask }], tools: [{ type: 'function', function: { name: 'mcp__lab__utc' } }] }, turn = {}
    let asked = 0
    await prepare({ engine: { state: {}, json: async () => (asked++, {}) }, body, turn, ask, folder: __dirname, mode, signal: new AbortController().signal, used: 100 })
    assert.match(JSON.stringify(body.messages), /The clock of this PC shows/)
    assert.equal(body.tool_choice, undefined); assert.equal(asked, 0, 'The model is not asked anything before')
  }
})
test('The day is the one of the person', () => { const d = new Date(2026, 11, 22, 23, 30); assert.equal(day(d), '2026-12-22') })
