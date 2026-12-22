'use strict'
const assert = require('node:assert/strict'),
  v = require('../app/record-view.cjs')
let n = 0
function pass(x, label) {
  assert.ok(x, label)
  n++
  console.log('PASS  ' + label)
}
const file = (file, rows) => ({ file, rows })
const a = file('batch-2024-03-12.csv', ['id,category', 'A,high', 'B,low', 'C,high'])
const b = file('batch-2024-03-13.csv', ['category,id', 'low,A', 'high,D'])
const c = file('batch-2024-03-14.csv', ['id,category', 'C,low', 'B,high'])
const group = (x) => v.merge(x)?.groups?.[0]?.values
pass(group([b, a])?.get('high')?.join() === 'C,D', 'Date wins over input order with columns rearranged')
pass(group([c, a, b])?.get('high')?.join() === 'B,D', 'Three revisions reconciled by the same key')
pass(
  group([
    { ...a, file: 'q-v4.csv' },
    { ...b, file: 'q-v9.csv' },
  ])
    ?.get('low')
    .join() === 'A,B',
  'Versions use numeric order',
)
pass(
  group([
    { ...a, file: 'mon.csv' },
    { ...b, file: 'tuesday.csv' },
  ])
    ?.get('low')
    .join() === 'A,B',
  'Adjacent named days in order',
)
for (const [name, other] of [
  ['Equal dates', { ...b, file: 'other-2024-03-12.csv' }],
  ['Invalid calendar day', { ...b, file: 'other-2024-02-31.csv' }],
  ['No version', { ...b, file: 'another.csv' }],
  ['Mixed naming', { ...b, file: 'sunday.csv' }],
  ['Duplicate identifier', { ...b, rows: [...b.rows, 'low,D'] }],
  ['Empty identifier', { ...b, rows: [...b.rows, 'low,'] }],
  ['Uneven fields', { ...b, rows: [...b.rows, 'low,D,S'] }],
  ['Different schema', { ...b, rows: ['category,name', 'high,D'] }],
  ['Unsupported quoted field', { ...b, rows: [...b.rows, '"low,med",F'] }],
  ['Different type', { ...b, file: 'b-2024-03-13.txt' }],
])
  pass(!v.merge([a, other]), name + ' never yields a guessed join')
const read = (x, i) => [
  { role: 'assistant', tool_calls: [{ id: i, function: { name: 'read' } }] },
  {
    role: 'tool',
    tool_call_id: i,
    content:
      '<path>' +
      x.file +
      '</path>\n<type>file</type>\n<content>\n' +
      x.rows.map((r, index) => index + 1 + ': ' + r).join('\n') +
      '\n\n(End of file - total ' +
      x.rows.length +
      ' lines)\n</content>',
  },
]
const q = 'what is the total high across exports, latest revision wins'
const msg = [{ role: 'user', content: q }, ...read(a, 'a'), ...read(b, 'b')]
pass(
  v.summarize(msg, q)?.startsWith('2 high out of 4'),
  'Compute a requested category from actual returned rows',
)
pass(!v.summarize(msg, 'how many high?'), 'No version policy assumed')
pass(!v.summarize(msg, q + ' and explain why'), 'Do not turn explanation into a bare count')
const partial = structuredClone(msg)
partial.at(-1).content = partial.at(-1).content.replace('total 3', 'total 32')
pass(!v.summarize(partial, q), 'Reject partial reads')
const extra = structuredClone(msg)
extra.splice(
  1,
  0,
  { role: 'assistant', tool_calls: [{ id: 'g', function: { name: 'glob' } }] },
  { role: 'tool', tool_call_id: 'g', content: 'batch-2024-03-14.csv' },
)
pass(!v.summarize(extra, q), 'An unread export prevents a complete result')
const follow = 'updated it, how many now?'
const repeated = [
  ...structuredClone(msg),
  { role: 'user', content: follow },
  ...read(a, 'again1'),
  ...read({ ...b, rows: [...b.rows, 'high,E'] }, 'again2'),
]
pass(
  v.summarize(repeated, follow)?.startsWith('3 high out of 5'),
  'Follow-up uses fresh exports and prior version policy',
)
const changed = structuredClone(repeated)
pass(
  v.current(changed) > 0 &&
    changed[2].content.startsWith('Historical read') &&
    changed.at(-1).content === repeated.at(-1).content,
  'Only older copies are reduced',
)
pass(v.current(changed) === 0, 'Reduction does not repeat')
const history = structuredClone(repeated)
history[5].content = 'compare with the earlier state'
pass(!v.current(history), 'Retain old values when comparing revisions')
const projected = {
  tools: [{ function: { name: 'edit' } }],
  messages: [
    { role: 'user', content: 'append to the file' },
    ...read(file('Name.md', ['1: First', '\tindent', 'last   ', '']), 'e'),
  ],
}
const saved = structuredClone(projected)
pass(
  v.editView(projected) === 1 &&
    projected.messages.at(-1).content.endsWith('\n1: First\n\tindent\nlast   \n'),
  'Editor receives exact rows, nested numbers, tabs and trailing whitespace',
)
pass(v.editView(projected) === 0, 'Projection is idempotent')
pass(
  !v.editView({ ...saved, tools: [] }) && saved.messages.at(-1).content.includes('End of file'),
  'Keep normal reader display outside editing',
)
const stray = structuredClone(saved)
stray.messages.at(-1).tool_call_id = 'other'
pass(v.editView(stray) === 0, 'Unpaired tool output is never trusted as a file')
const truncated = structuredClone(saved)
truncated.messages.at(-1).content = truncated.messages.at(-1).content.replace('total 4', 'total 7')
pass(v.editView(truncated) === 0, 'A partial range is never promoted to a complete edit source')
const numbered = structuredClone(saved)
numbered.messages[0].content = 'which line mentions the number?'
pass(v.editView(numbered) === 0, 'Line-oriented questions retain line metadata')
const m = require('../app/file-scope.cjs')
const question = 'compare the old settings with the current values, are they still the same?'
const now = [file('north.ini', ['RETRIES = 45', 'ROWS=3']), file('south.ini', ['RETRIES = 12', 'ROWS=3'])]
const previous = [
  { role: 'user', content: 'read the first file' },
  ...read(file('north.ini', ['RETRIES = 33', 'ROWS=3']), 'old'),
]
const readings = (files) => [
  ...previous,
  { role: 'user', content: question },
  ...read(files[0], 'north'),
  ...read(files[1], 'south'),
]
const compare = (rows = now, q = question) =>
  m.temporalComparison(
    readings(rows),
    rows.map((v) => v.file),
    q,
  )
pass(
  compare().includes('previously 33') && compare().includes('12 (earlier value unverified)'),
  'Cross-file differences and earlier observations stay distinct',
)
pass(!compare(now, question + ' explain why'), 'An explanation stays with the model')
pass(!compare([now[0], file('south.ini', ['DISABLED=1', 'ROWS=3'])]), 'Do not compare unrelated field names')
pass(
  !compare([file('north.ini', ['PIN=1234']), file('south.ini', ['PIN=5667'])]),
  'Do not quote sensitive numeric fields',
)
pass(
  !compare([now[0], file('south.ini', ['RETRIES=3', 'RETRIES=5'])]),
  'Ambiguous same-name fields stay off the direct path',
)
let checked = 0
for (let test = 0; test < 500; test++) {
  const source = [],
    oracle = new Map()
  for (let rev = 1; rev <= 5; rev++) {
    const data = ['record_id\tresult']
    for (let j = 0; j < 30; j++) {
      const key = 'k' + ((j + test + rev * 3) % 71),
        value = (test + j * rev) % 3 === 0 ? 'pending' : 'complete'
      data.push(key + '\t' + value)
      oracle.set(key, value)
    }
    source.unshift(file('records-v' + rev + '.tsv', data))
  }
  const actual = group(source)
  for (const [key, value] of oracle) assert.ok(actual.get(value).includes(key))
  assert.equal([...actual.values()].flat().length, oracle.size)
  checked += 150
}
pass(checked === 75000, '500 reorderings with 75,000 tabular records checked against a separate expected map')
console.log(n + ' record checks passed.')
