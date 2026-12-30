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
test('The app counts the days, and not the model', () => {
  // Asked aloud on a real PC, the model named today for tomorrow, and once a day of the wrong year.
  const late = new Date('2026-12-31T03:30:00Z'), said = (s, zone = 'America/New_York') => answer(s, late, zone)
  for (const [s, want] of [['What day is it tomorrow?', /Tomorrow is Thursday, 31 December 2026\./], ["what's tomorrow's date", /Tomorrow is Thursday, 31 December/], ['Hey, can you tell me what day it is tomorrow?', /Tomorrow is Thursday/], ['Is tomorrow Thursday?', /Tomorrow is Thursday/], ['what day is it to morrow?', /Tomorrow is Thursday/], ['What day was yesterday?', /Yesterday was Tuesday, 29 December/],
    ['What day of the week is it the day after tomorrow?', /The day after tomorrow is Friday, 1 January 2027\./], ['What was the date the day before yesterday?', /The day before yesterday was Monday, 28 December/], ['What date is it in two weeks?', /In two weeks is Wednesday, 13 January 2027\./], ['What day was it 3 days ago?', /3 days ago was Sunday, 27 December/], ['What will the date be a week from today?', /A week from today is Wednesday, 6 January 2027/]]) {
    assert.match(said(s), want, s)
    assert.match(said(s), /shows \d?\d:30.* on Wednesday, 30 December 2026 .*No tool is needed\.$/, s)
  }
  assert.match(said('What day is it tomorrow?', 'Asia/Tokyo'), /Tomorrow is Friday, 1 January 2027/, 'the day of the person, and not the one in UTC')
  for (const s of ['What is due tomorrow?', 'What day is the meeting tomorrow?', 'What is the weather tomorrow?', 'Is the store open tomorrow?', 'Remind me tomorrow', 'What did I do yesterday?', 'What should I do in two days?', 'What is the date of the exam in two weeks?', 'What time is it tomorrow in Tokyo?', 'What day of the week is best for two days off?']) assert.equal(said(s), '', s)
})
test('Another place gets its own time', () => {
  for (const [s, want] of [['time in tokyo right now', /In tokyo it is 0?(?:4|16):59/], ['what time is it in Norway', /UTC\+01:00/], ['what time is it in pakistan right now', /UTC\+05:00/], ['what time is it in india', /UTC\+05:30/], ['what is the time in the UK', /UTC\+00:00/], ['what time is it in the us', /New York.*Chicago.*Denver.*Los Angeles/], ['what time is it in islamabad', /In islamabad it is .*UTC\+05:00/], ['what time is it in springfield', /no time zone stored under the name springfield/],
    ['what time is it in San Juan?', /Puerto Rico 0?3:59 .*San Juan 0?4:59/], ['what time is it in georgia', /New York 0?2:59 .*Tbilisi 11:59/], ['what time is it in Córdoba', /Madrid 0?8:59 .*Cordoba 0?4:59/], ['time in petersburg now', /no time zone stored under the name petersburg/]]) assert.match(ny(s), want, s)
  assert.match(answer('what time is it in new york', new Date('2026-07-01T12:00:00Z'), 'Asia/Tokyo'), /In new york it is 0?8:00/, 'Summer time counts')
})
test('A place that ends in "is" keeps its name', () => {
  for (const [s, want] of [['what time is it in Paris', /In Paris it is 0?8:59 .*UTC\+01:00/], ['what time is it in Paris?', /In Paris it is/], ['what time is it in Tunis', /In Tunis it is .*UTC\+01:00/], ['what time is it in Indianapolis', /In Indianapolis it is 0?2:59/], ['time in Memphis right now', /In Memphis it is 0?1:59/], ['what time is it in Atlantis', /no time zone stored under the name Atlantis/],
    ['what time is it in Paris now', /In Paris it is/], ['what time in Rome is it', /In Rome it is/], ['what time is it in Tokyo, please', /In Tokyo it is/]]) assert.match(ny(s), want, s)
})
test('Countries by their other names, and big cities and states inside the zone of a neighbour', () => {
  for (const [s, want] of [['what time is it in Turkey', /In Turkey it is .*UTC\+03:00/], ['what time is it in the Czech Republic', /UTC\+01:00/], ['what time is it in Korea', /UTC\+09:00/], ['what time is it in Holland', /UTC\+01:00/], ['what time is it in Myanmar', /UTC\+06:30/], ['what time is it in Bosnia and Herzegovina', /UTC\+01:00/],
    ['what time is it in Mumbai', /In Mumbai it is .*UTC\+05:30/], ['what time is it in Beijing', /UTC\+08:00/], ['what time is it in San Francisco', /UTC-08:00/], ['what time is it in Washington DC', /UTC-05:00\)\. Say/], ['what time is it in St. Petersburg', /UTC\+03:00/], ['what time is it in Saint Petersburg', /UTC\+03:00/], ['what time is it in Saint Louis', /UTC-06:00/],
    ['what time is it in Hawaii', /UTC-10:00/], ['what time is it in Texas', /Chicago .*Denver /], ['what time is it in Washington', /New York .*Los Angeles /]]) assert.match(ny(s), want, s)
})
test('A town with its country or state', () => {
  for (const [s, want] of [['what time is it in Sydney, Australia', /In Sydney, Australia it is 0?6:59 .*UTC\+11:00/], ['what time is it in Paris, France', /UTC\+01:00\)\. Say/], ['what time is it in Georgia, USA', /UTC-05:00\)\. Say/], ['what time is it in Springfield, Illinois', /UTC-06:00\)\. Say/],
    // Not the Paris that has a zone, and a London that the app cannot place.
    ['what time is it in Paris, Texas', /no time zone stored under the name Paris, Texas/], ['what time is it in Sochi, Russia', /no time zone stored under the name Sochi, Russia/], ['what time is it in Russia', /has several time zones/], ['what time is it in Kingston, Jamaica', /In Kingston, Jamaica it is/], ['what time is it in London, Ontario', /no time zone stored under the name London, Ontario/]]) assert.match(ny(s), want, s)
  // The model knows how far such a town is from UTC. The time stands beside each difference, because it takes seven hours away where five are right.
  assert.match(ny('what time is it in London, Ontario'), /do not calculate: UTC-11:00 .*UTC-05:00 0?2:59 .*UTC\+00:00 0?7:59 .*UTC\+05:45 (?:13:44|1:44 PM)/)
  for (const s of ["what's the time in London, Ontario", 'current time in London, Ontario', 'What is the current time in the Bay Area?']) assert.match(ny(s), /do not calculate: UTC-11:00/)
  for (const s of ['What is the time in the last log entry?', 'what is the time in my calendar for the dentist', 'What is the time in minutes for a soft boiled egg?', 'what is the time in 24 hour format']) assert.doesNotMatch(ny(s), /no time zone/, s)
  assert.equal(ny('what is the time in report.txt'), '')
  assert.equal(ny('what is the date in the report, and who wrote it'), '')
})
test('Several places in one question', () => {
  // Each with its own time, and never the time of the last one for all of them.
  for (const [s, want] of [['what time is it in New York, London, Tokyo', /In New York it is 0?2:59.*In London it is 0?7:59.*In Tokyo it is 0?4:59/], ['what time is it in London and Tokyo', /In London it is .*UTC\+00:00.*In Tokyo it is .*UTC\+09:00/], ['what time is it in London, Tokyo', /In London it is .*In Tokyo it is/], ['what time is it in Tokyo, Singapore', /In Tokyo it is .*UTC\+09:00.*In Singapore it is .*UTC\+08:00/], ['what time is it in Boston, Seattle, and Paris', /In Boston .*In Seattle .*In Paris/],
    ['what time is it in Dublin, Ohio', /In Dublin, Ohio it is .*UTC-05:00/], ['what time is it in Shibuya, Tokyo', /In Shibuya, Tokyo it is .*UTC\+09:00/], ['what time is it in Munich, Germany', /In Munich, Germany it is .*UTC\+01:00/], ['what time is it in London, UK', /In London, UK it is .*UTC\+00:00/], ['what time is it in Springfield, London, Tokyo', /no time zone stored under the name Springfield, London, Tokyo/]]) assert.match(ny(s), want, s)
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
