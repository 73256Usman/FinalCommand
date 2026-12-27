'use strict'
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { real, fix, describe, note, typed } = require('../app/places.cjs')
const places = { Home: 'C:\\Users\\Sam', Desktop: 'C:\\Users\\Sam\\OneDrive\\Desktop', Documents: 'D:\\Docs', Downloads: 'C:\\Users\\Sam\\Downloads', drives: ['C:\\', 'D:\\'] }
const there = (...list) => (p) => list.includes(p)

test('The end of the project folder is not repeated in a path', () => {
  const { correct } = require('../app/typed-names.cjs')
  // A path that repeats the end of the project folder means the folder itself.
  const fs = require('node:fs'), path = require('node:path'), top = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fc-own-')), folder = path.join(top, 'Projects', 'General')
  fs.mkdirSync(path.join(folder, 'src'), { recursive: true }); fs.writeFileSync(path.join(folder, 'a.md'), 'x')
  const to = (name, input) => { const call = { function: { name, arguments: JSON.stringify(input) } }; correct(call, '', '', folder); return Object.values(JSON.parse(call.function.arguments))[0] }
  assert.ok(to('doc_analytics', { outputPath: 'Projects/General/guide.pdf' }) === 'guide.pdf' && to('write', { file_path: './Projects/General/sub/b.md' }) === 'sub/b.md' && to('read', { file_path: 'General\\a.md' }) === 'a.md', 'the end of the own folder is not repeated in a path')
  assert.ok(to('write', { file_path: 'General/a.md' }) === 'General/a.md' && to('write', { file_path: 'src/a.md' }) === 'src/a.md' && to('write', { file_path: 'Projects/Other/a.md' }) === 'Projects/Other/a.md', 'any other path stays as it is')
  fs.mkdirSync(path.join(folder, 'Projects'))
  assert.ok(to('write', { file_path: 'Projects/General/a.md' }) === 'Projects/General/a.md', 'a folder of that name in the project is meant when it is there')
  fs.rmSync(top, { recursive: true })
})
test('An attached file is found by the name that the person sees', () => {
  // The first call was grep on "server.log" in the project, where it does not lie, and the model gave up on the right file.
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { correct } = require('../app/typed-names.cjs'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-given-')), copy = path.join(dir, 'files', 'server.log'), work = path.join(dir, 'work')
  try {
    for (const d of [path.dirname(copy), work]) fs.mkdirSync(d); fs.writeFileSync(copy, 'x'); fs.writeFileSync(path.join(work, 'own.log'), 'x'); fs.writeFileSync(path.join(path.dirname(copy), 'own.log'), 'x')
    const seen = JSON.stringify([{ role: 'user', content: 'Attached: ' + JSON.stringify([{ name: 'server.log', readOnlyCopy: copy }, { name: 'own.log', readOnlyCopy: path.join(path.dirname(copy), 'own.log') }]) }])
    const run = (name, args) => { const c = { function: { name, arguments: JSON.stringify(args) } }; correct(c, 'Is there a sign-in in this log?', seen, work); return path.resolve(work, JSON.parse(c.function.arguments).path || JSON.parse(c.function.arguments).file_path) }
    assert.equal(run('grep', { pattern: 'x', path: 'server.log' }), copy); assert.equal(run('read', { file_path: './Server.log' }), copy)
    assert.equal(run('read', { file_path: 'own.log' }), path.join(work, 'own.log'), 'a file of the project comes first')
    assert.equal(run('write', { file_path: 'server.log', content: 'y' }), path.join(work, 'server.log'), 'the copy is never written to')
    assert.equal(run('read', { file_path: 'other.log' }), path.join(work, 'other.log'))
    const c = { function: { name: 'doc_analytics', arguments: JSON.stringify({ action: 'create_spreadsheet', file: 'server.log', sheets: [] }) } }; correct(c, 'Make a workbook', seen, work); assert.equal(JSON.parse(c.function.arguments).file, 'server.log', 'a new file never takes the place of the copy')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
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
test('a look-alike domain, a host or a ticket in a script is no slip', () => {
  const { correct } = require('../app/typed-names.cjs')
  const run = (name, args, ask) => { const c = { function: { name, arguments: JSON.stringify(args) } }; correct(c, ask, ''); return JSON.parse(c.function.arguments) }
  for (const [name, args, ask] of [
    ['run_python', { code: 'bad = ["northwnid.com", "norhtwind.com"]' }, 'Search logs/mail.csv for look-alikes of our domain northwind.com.'], ['write', { file_path: 'block.txt', content: 'northwnid.example\nnorhtwind.example' }, 'Our domain is northwind.example. Write a block list of look-alikes to block.txt.'],
    ['grep', { pattern: 'srv-0412|srv-0124' }, 'Compare srv-0142 with its neighbours'], ['write', { file_path: 'notes.md', content: 'INC-20413 and INC-20431.' }, 'Which tickets are close to INC-20431? Write notes.md'], ['pwsh', { command: 'Get-Process svhcost' }, 'is svchost.exe fine?'],
    ['read', { file_path: 'logs/srv-0412/edge.log' }, 'Compare srv-0142 with its neighbours'], ['grep', { path: '\\\\contsoo-files\\share' }, 'is contoso-files fine?'], ['read', { file_path: 'logs/srv-0412.log' }, 'Compare srv-0142 with its neighbours'], ['write', { file_path: 'INC-20413.md', content: 'x' }, 'open a ticket beside INC-20431'],
  ]) assert.deepEqual(run(name, args, ask), args)
  // The folder of a path is still put right.
  for (const p of ['tax-reciepts/a.txt', 'C:\\x\\tax-reciepts\\a.txt']) assert.deepEqual(run('write', { file_path: p, content: 'tax-reciepts' }, 'put it into tax-receipts'), { file_path: p.replace('reciepts', 'receipts'), content: 'tax-reciepts' })
  for (const [name, args, ask, right] of [
    ['pwsh', { command: 'mkdir kudnen_2026' }, 'make a folder kunden_2026', { command: 'mkdir kunden_2026' }], ['run_python', { code: 'os.listdir("kudnen_2026")' }, 'list the files in kunden_2026', { code: 'os.listdir("kunden_2026")' }], ['glob', { pattern: '**/fqc-list*' }, 'find fcq-list', { pattern: '**/fcq-list*' }],
    ['write', { file_path: 'claendar_2026.ics' }, 'write calendar_2026.ics', { file_path: 'calendar_2026.ics' }], ['pwsh', { command: 'tar xf fqc_backup.tar.gz' }, 'unpack fcq_backup.tar.gz', { command: 'tar xf fcq_backup.tar.gz' }],
  ]) assert.deepEqual(run(name, args, ask), right)
  assert.deepEqual(run('pwsh', { command: 'dir', cwd: 'tax-reciepts' }, 'list tax-receipts'), { command: 'dir', cwd: 'tax-receipts' })
})
test('a script or a command keeps the name of its new file', () => {
  const { correct } = require('../app/typed-names.cjs')
  const run = (name, args, ask) => { const c = { function: { name, arguments: JSON.stringify(args) } }; correct(c, ask, ''); return JSON.parse(c.function.arguments) }
  for (const [name, args, ask] of [
    ['run_python', { code: "df = read('customers.csv')\ndf.to_csv('customers_new.csv')" }, 'remove the duplicates from customers.csv, save the result as a new file, keep the original'],
    ['pwsh', { command: 'Copy-Item invoices.csv invoices_bak.csv' }, 'make a backup of invoices.csv'],
    ['run_python', { code: "open('ind_84.txt', 'w')" }, 'split thenind_84.txt'],
    ['edit', { file_path: 'readme.html', old_string: 'x', new_string: 'https://github.com/me' }, 'link my page, i moved away from gitlab.com'],
  ]) assert.deepEqual(run(name, args, ask), args)
  for (const [name, args, ask, right] of [
    ['read', { file_path: 'ind_84.txt' }, 'open thenind_84.txt', { file_path: 'thenind_84.txt' }], ['read', { file_path: 'mybudget_2027.xlsx' }, 'open my_budget_2027.xlsx', { file_path: 'my_budget_2027.xlsx' }], ['read', { file_path: 'C:\\Jörg Übel\\Prüfng_2027.txt' }, 'open Prüfung_2027.txt', { file_path: 'C:\\Jörg Übel\\Prüfung_2027.txt' }],
    ['doc_analytics', { action: 'extract_doc', file: 'ind_84.pdf' }, 'what does thenind_84.pdf say', { action: 'extract_doc', file: 'thenind_84.pdf' }], ['doc_analytics', { action: 'build_slides', file: 'ind_84.pptx' }, 'shorten thenind_84.pptx', { action: 'build_slides', file: 'ind_84.pptx' }],
    ['run_python', { file: 'ind_84.py' }, 'run thenind_84.py', { file: 'thenind_84.py' }],
  ]) assert.deepEqual(run(name, args, ask), right)
})
