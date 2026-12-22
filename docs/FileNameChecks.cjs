'use strict'
// Which files named in an answer can be opened, and which are left alone.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict')
const { find } = require('../app/file-names.cjs')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-names-'))
const put = (p, when) => {
  const f = path.join(dir, p)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.writeFileSync(f, 'x')
  if (when) fs.utimesSync(f, when, when)
  return f
}
try {
  const report = put('ready/Year report.pdf'), old = put('a/list.csv', 1000), fresh = put('b/list.csv', 2000)
  put('node_modules/pkg/index.js')
  const got = find(dir, ['Year report.pdf', 'list.csv', 'a/list.csv', 'missing.pdf', 'index.js', report, '../outside.txt'])
  assert.equal(got['Year report.pdf'], report, 'a bare name with spaces is found in a folder below')
  assert.equal(got['list.csv'], fresh, 'the newest of two files with one name')
  assert.equal(got['a/list.csv'], old, 'a path inside the folder is exact')
  assert.equal(got[report], report, 'a full path')
  assert.ok(!('missing.pdf' in got) && !('index.js' in got) && !('../outside.txt' in got), 'nothing is made up and packages are skipped')
  assert.equal(find(dir, ['READY/year REPORT.pdf'])['READY/year REPORT.pdf']?.toLowerCase(), report.toLowerCase(), 'capital letters do not matter')
  for (const bad of ['\\\\server\\share\\a.pdf', '//server/share/a.pdf', '//example.com/a.html']) assert.deepEqual(find(dir, [bad]), {}, 'another computer is never asked: ' + bad)
  assert.deepEqual(find('\\\\server\\share', ['a.pdf']), {}, 'nor a folder on one')
  assert.deepEqual(find(dir, null), {})
  assert.deepEqual(find(dir, [3, '', 'a\0.pdf', 'x'.repeat(500)]), {})
  assert.deepEqual(find('', ['list.csv']), {}, 'without a folder only full paths count')
  for (let i = 0; i < 400; i++) put('many/' + i + '/f.txt')
  const t = Date.now()
  find(dir, ['never there.pdf'])
  assert.ok(Date.now() - t < 1500, 'a big folder does not hold the window up')
  console.log('PASS FileNameChecks')
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}
