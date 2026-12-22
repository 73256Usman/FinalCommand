'use strict'
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { real, fix, describe, note, typed } = require('../app/places.cjs')
const places = { Home: 'C:\\Users\\Sam', Desktop: 'C:\\Users\\Sam\\OneDrive\\Desktop', Documents: 'D:\\Docs', Downloads: 'C:\\Users\\Sam\\Downloads', drives: ['C:\\', 'D:\\'] }
const there = (...list) => (p) => list.includes(p)

test('the home folder in any spelling is the real one', () => {
  for (const h of ['~', '$HOME', '$env:USERPROFILE', '${env:USERPROFILE}', '%USERPROFILE%'])
    assert.equal(real(h + '\\Downloads\\a.txt', places), 'C:\\Users\\Sam\\Downloads\\a.txt')
  assert.equal(real('~/projects/x', places), 'C:\\Users\\Sam\\projects\\x')
})
test('a moved Documents or Desktop folder is found', () => {
  assert.equal(real('~/documents/tax', places), 'D:\\Docs\\tax')
  assert.equal(real('C:\\Users\\Sam\\Desktop\\a.png', places, there('C:\\Users\\Sam\\OneDrive\\Desktop\\a.png')), 'C:\\Users\\Sam\\OneDrive\\Desktop\\a.png')
})
test('a shortened path leads to the real folder, but only when something is there', () => {
  assert.equal(real('\\user\\Documents', places, there('D:\\Docs')), 'D:\\Docs')
  assert.equal(real('\\user\\Documents\\no\\such.txt', places, there('D:\\Docs')), '\\user\\Documents\\no\\such.txt')
})
test('existing and relative paths stay as they are', () => {
  assert.equal(real('E:\\Work\\Documents\\a.txt', places, there('E:\\Work\\Documents\\a.txt', 'D:\\Docs')), 'E:\\Work\\Documents\\a.txt')
  assert.equal(real('Documents/a.txt', places, there('D:\\Docs')), 'Documents/a.txt')
})
test('only path fields change', () => {
  const args = { file_path: '~/Downloads/a.txt', content: '~/Downloads' }
  assert.deepEqual(fix(args, places), { file_path: 'C:\\Users\\Sam\\Downloads\\a.txt', content: '~/Downloads' })
  assert.equal(fix(args, undefined), args)
})
test('the model is told the folders and drives, but only when the request means them', () => {
  assert.match(describe(places), /Documents = D:\\Docs.*Drives: C:\\ D:\\/)
  const say = (content) => { const m = [{ role: 'user', content }]; note(m, places); return m[0].content }
  for (const s of ['put it in my downloads folder', 'whats on my desktop', 'check the audit folder on my D drive', 'download this and install it']) assert.notEqual(say(s), s)
  for (const s of ['fix the bug in app.py', 'summarise the documents in this project', 'what does this function do']) assert.equal(say(s), s)
  assert.equal(typed(say('whats on my desktop')), 'whats on my desktop')
})
test('a swapped letter in a name that the user typed is put right', () => {
  const { correct } = require('../app/typed-names.cjs')
  const run = (args, ask, seen) => { const c = { function: { arguments: JSON.stringify(args) } }; correct(c, ask, seen); return JSON.parse(c.function.arguments) }
  const ask = 'download http://x/fcq-price-list.csv and sort report_2024.xlsx'
  assert.deepEqual(run({ code: 'open("fqc-price-list.csv"); open("report_2042.xlsx")' }, ask), { code: 'open("fcq-price-list.csv"); open("report_2024.xlsx")' })
  // A file that really exists under the other name stays, and so do ordinary words.
  assert.deepEqual(run({ file_path: 'report_2042.xlsx' }, ask, 'found report_2042.xlsx'), { file_path: 'report_2042.xlsx' })
  assert.deepEqual(run({ q: 'form from trial trail' }, 'the from trail file'), { q: 'form from trial trail' })
})
