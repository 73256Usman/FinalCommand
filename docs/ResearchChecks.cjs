'use strict'
const assert = require('node:assert/strict')
const p = require('../app/passages.cjs'),
  routes = require('../app/work-connectors.cjs'),
  short = require('../app/short-answer.cjs'),
  source = require('../app/sources.cjs')
let total = 0
function check(x, msg) {
  assert.ok(x, msg)
  console.log('PASS  ' + msg)
  total++
}
const from = (q) => routes.intent(q).select
const url = 'https://www.iana.org/assignments/http-status-codes',
  ref = 'https://www.rfc-editor.org/rfc/rfc6585.html'
const request = 'can u compare 431 in notes.csv with ' + url + ' and ' + ref + ' what should it say?'
check(from(request) === 'compare_sources', 'Enable mixed evidence for an explicit file and public addresses')
check(from('read ' + url) === 'browse_page', 'Ordinary reading stays a single-page action')
check(from('dont ' + request) !== 'compare_sources', 'A negative request starts no comparison')
check(
  from('please compare ' + url + ' and ' + ref) === 'compare_sources',
  'Two public sources may be compared without a file',
)
check(
  from('compare ' + url + ' and ' + ref + ' then post it') !== 'compare_sources',
  'Do not authorize publication through a comparison',
)
check(
  !require('../app/pro-intent.cjs').parse('compare notes.csv against ' + url + ' then send the file'),
  'No implicit file transfer',
)
check(
  !require('../app/pro-intent.cjs').parse('compare notes.csv and other.csv with ' + url),
  'No guessing between two records',
)
const html =
  '<table><tr><th>Label</th><th>Value</th></tr><tr><td>Item A</td><td>247</td></tr><tr><td>Item B</td><td>561</td></tr></table>'
const src = source.page({ url, raw: html, type: 'text/html' })
check(
  /Item A\s+247\s+Item B\s+561/.test(src.text) && !src.text.includes('247Item'),
  'Preserve table headings, cells and row boundaries',
)
const doc =
  'contents 999 ............... 54\n' +
  'other row value\n'.repeat(680) +
  '999 Target row\n' +
  'other row value\n'.repeat(200)
check(
  p.excerpt(doc, 'can u check 999?', 400).includes('999 Target row'),
  'Locate a referenced value beyond the first page',
)
check(
  p.excerpt(doc, 'what is the page about?', 300) === doc.slice(0, 300),
  'No specific terms keeps the opening passage',
)
check(
  p.firstHeading(
    'just the first section heading please\n\n18.  Quality review\n18.1.  Definitions\nAppendix',
  ) === '18.  Quality review',
  'Prefer the supplied top-level section heading',
)
check(
  p.firstHeading(
    'copy the first heading only from this text\n## Research log\nThis is a test document with a heading.',
  ) === 'Research log',
  'Read a Markdown heading',
)
check(
  !p.firstHeading('explain the first heading in this text only\n## Contact log\nAn explanatory request.'),
  'Leave analysis to the model',
)
check(
  !p.firstHeading(
    'just show the first heading please\nplain introductory prose with no heading in the text.',
  ),
  'Do not invent headings',
)
const a = { file: 'pins.csv', excerpt: 'client,1.3.1' }
const b = { url: 'https://pypi.org/project/client/', release: { name: 'client', version: '1.4.0' } }
const c = {
  url: 'https://api.github.com/repos/test/client/releases/latest',
  release: { name: 'client', version: '1.4.0' },
}
const infer = (local, left, right, question = 'do these release versions match?') =>
  p.agreement({ question }, { records: [local, left, right], urls: [left.url, right.url] })
check(
  infer(a, b, c)?.includes('differs') && infer(a, b, c).includes('1.3.1'),
  'Separate local disagreement from public agreement',
)
check(
  infer({ ...a, excerpt: 'client v1.4.0' }, b, c)?.includes('matches'),
  'Read a matching release from a report',
)
check(!infer(a, b, b), 'Two copies of one source count once')
check(!infer(a, b, { ...c, release: { name: 'other', version: '1.4.0' } }), 'Reject unrelated repo metadata')
check(
  !infer(a, b, { ...c, release: { name: 'client', version: '1.3.0' } }),
  'Reject conflicting public releases',
)
check(!infer({ ...a, partial: true }, b, c), 'Do not announce agreement from an incomplete local record')
check(!infer({ ...a, excerpt: 'client 1.4.0\nclient 1.3.1' }, b, c), 'Do not collapse multiple release lines')
check(!infer(a, b, c, 'explain how this version changed'), 'Request for an explanation stays generative')
const fallback = short.finish('The draft describes 88 volunteers.', {
  url,
  question: 'project',
  source: 'This project has a [draft] name and further details.',
  words: 110,
})
check(
  !fallback.includes('function finish') && fallback.includes('\\[draft\\]'),
  'Escape punctuation correctly in fallback text',
)
;(async () => {
  for (const [q, msg] of [
    ['compare ' + url + ' and ' + url, 'Same URL'],
    ['compare https://a.example/document?token=sample and ' + url, 'Private query'],
  ]) {
    let calls = 0
    await assert.rejects(() =>
      p.compare(routes.intent(q).extension, null, {
        ask: async () => {
          calls++
        },
        check: async () => {
          throw Error('unexpected request')
        },
      }),
    )
    check(!calls, msg + ' rejected before a web request')
  }
  const pages = require('../app/passages.cjs')
  const compare = (
    question = 'is the name for 605 right?',
    other = '5.  605 Detected event',
    local = '605,Detected event',
  ) =>
    pages.agreement(
      { question },
      {
        urls: ['https://one.example', 'https://two.example'],
        records: [
          { file: 'events.csv', excerpt: 'Code,Description\n' + local },
          {
            url: 'https://one.example',
            excerpt:
              '604    Unknown   ref\n605      Detected event   specification\n606     Unassigned    spec',
          },
          { url: 'https://two.example', excerpt: other },
        ],
      },
    )
  check(
    compare().includes('matches') && !compare().includes('Unassigned'),
    'An adjacent label cannot contaminate a verified ID',
  )
  check(compare(undefined, undefined, '605,Old name').includes('differs'), 'Report a mismatched local label')
  check(!compare(undefined, '605 Another event'), 'No certificate of agreement for conflicting labels')
  check(
    !compare(undefined, '605 Detected event\n605 Different event'),
    'Ambiguous remote key prevents a direct receipt',
  )
  check(!compare(undefined, undefined, '605,Old\n605,Duplicate'), 'No verdict for a duplicate local key')
  check(
    !compare('what is the correct name and explain why for 605'),
    'An additional analysis request stays open',
  )
  check(!compare('are 605 and 606 right?'), 'Multiple queried IDs stay on the general comparison path')
  const bindings = require('../app/fact-scope.cjs')
  const proof = (key, term) => [
    { role: 'user', content: 'read the specification of ' + key },
    { role: 'assistant', tool_calls: [{ id: key, function: { name: 'read' } }] },
    { role: 'tool', tool_call_id: key, content: 'local evidence for ' + key + ' ' + term },
    { role: 'assistant', content: key + ' has ' + term },
  ]
  const build = [
    ...proof('Q-108', 'Screen-Mode'),
    ...proof('Q-206', 'Color-Code'),
    { role: 'user', content: 'use write to save a handoff for Q-108 and Q-206' },
  ]
  const links = bindings.collect(build)
  check(links?.links.length === 2, 'Source observations retain independent identifiers')
  check(
    !bindings.collect(build.filter((m) => m.role !== 'tool')),
    'Assistant claims alone do not create technical term constraints',
  )
  check(
    !bindings.collect([...build.slice(0, -1), { role: 'user', content: 'write a file for Q-108' }]),
    'One subject does not create a group constraint',
  )
  check(
    !bindings.conflicts('Q-108 Screen-Mode.\nQ-206 Color-Code.', links),
    'Preserve valid independent claims',
  )
  check(
    bindings.conflicts('Screen-Mode is supported on Q-108 and Q-206.', links),
    'Flag unwarranted extension across technical records',
  )
  check(
    bindings.conflicts('## Screen-Mode\nAvailable for Q-206.', links),
    'A heading can qualify an unsupported item',
  )
  check(bindings.conflicts('Both use Color-Code.', links), 'Do not project a property to the entire set')
  const prop = (text, file = 'news.md') => ({
    usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 },
    choices: [
      {
        finish_reason: 'stop',
        message: { content: JSON.stringify({ action: 'write', file_path: file, content: text }) },
      },
    ],
  })
  const invalid = prop('Q-108 has Color-Code.'),
    fixed = prop('Q-206 has Color-Code.')
  let n = 0
  const noRepair = await bindings.review(fixed, links, async () => {
    n++
  })
  check(noRepair === fixed && !n, 'An in-scope draft incurs no further generation')
  const safe = await bindings.review(invalid, links, async () => {
    n++
    return fixed
  })
  check(
    safe === fixed && n === 1 && safe.usage.total_tokens === 10,
    'One local replacement includes the cost of both drafts',
  )
  await assert.rejects(bindings.review(invalid, links, async () => invalid))
  check(true, 'A second scope conflict stops the file operation')
  await assert.rejects(
    bindings.review(invalid, links, async () => prop('Q-206 has Color-Code.', 'redirect.md')),
  )
  check(true, 'A correction may not redirect a saved note')
  console.log(total + ' research checks passed.')
})().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
