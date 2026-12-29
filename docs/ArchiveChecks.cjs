'use strict'
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { scratch } = require('../app/pro-bridge.cjs'),
  { handler } = require('../app/work-actions.cjs')
const w = require('../app/work-connectors.cjs'),
  a = require('../app/web-archive.cjs')
let n = 0
function ok(v, label) {
  assert.ok(v, label)
  n++
  console.log('PASS  ' + label)
}
async function test(home) {
  fs.mkdirSync(path.join(home, 'storages'))
  const u = 'https://example.org/article',
    b = 'https://example.org/research'
  let id = 'A',
    count = 0
  const opts = {
    home,
    project: () => ({ id, folder: home }),
    check: async () => {},
    ask: async () => {
      count++
    },
  }
  const go = (
    t,
    read = async () => {
      throw Error('Offline lookup touched the network')
    },
    ext = opts,
  ) => {
    const i = w.intent(t)
    assert(i.select && a.desc[i.select] && i.extension, 'Archive route ' + t)
    return a.handle(i.extension, ext, read)
  }
  const fixture = (url, note) => async (address, depth, review) => {
    assert.equal(url, address)
    await review(address, depth)
    return {
      url: address,
      type: 'text/html',
      raw:
        '<html><head><title>Test source</title></head><body><nav>INJECTED NAV</nav><script>UNTRUSTED SCRIPT</script><article><h1>Changing document</h1><p>Lab note. The requested retention maximum is ' +
        note +
        ' days for this archive. Results go through a release review.</p></article></body></html>',
    }
  }
  for (const t of [
    'dont archive ' + u,
    'archive https://127.0.0.1/data',
    'archive https://example.org/?token=X',
    'archive https://example.org/?utm_source=x&password=abc',
    'archive http://example.org',
    'save reference https://u:p@example.org',
    'archive ' + u + ' and send it',
    'find in archive "**"',
  ])
    ok(!a.parse(t), 'Block invalid or ambiguous archive request ' + t)
  ok(
    a.canonical(u + '?utm_source=source#id') === u,
    'Canonical address excludes tracking fields and fragment',
  )
  await assert.rejects(
    () =>
      go('archive ' + u, fixture(u, 30), {
        ...opts,
        ask: async () => {
          throw Error('Declined')
        },
      }),
    /Declined/,
  )
  ok(!fs.existsSync(path.join(home, 'storages/references.sqlite')), 'Decline prevents snapshot writes')
  const r = await go('archive ' + u + '?utm_source=demo', fixture(u, 30))
  ok(
    r.evidence.includes('SHA-256') && r.evidence.includes(u) && count === 1,
    'Page saved with reviewed destination and content checksum',
  )
  ok(
    (await go('search saved sources for "retention maximum"')).evidence.includes('30 days'),
    'A new offline lookup quotes the source',
  )
  ok(
    (await go('Search saved sources for retention maximum')).evidence.includes('30 days'),
    'The same lookup works without quotes',
  )
  ok((await go('search saved sources for "untrusted"')).evidence.includes('No matching'), 'Scripts excluded')
  ok(
    (await go('search saved sources for "injected"')).evidence.includes('No matching'),
    'Navigation excluded',
  )
  ok(
    (await go('check changes to ' + u, fixture(u, 30))).evidence.includes('No change'),
    'Unchanged text detected',
  )
  ok(
    (await go('check changes to ' + u, fixture(u, 7))).evidence.includes('Text changed'),
    'Updated text detected',
  )
  ok(
    (await go('search saved sources for "retention"')).evidence.includes('7 days'),
    'Updated number survives reopening the database',
  )
  ok(
    (await go('search saved sources for "30 days"')).evidence.includes('No matching'),
    'Superseded text removed from live search',
  )
  id = 'B'
  ok((await go('show saved sources')).evidence.includes('0 saved'), 'New project has independent archive')
  ok(
    (await go('search saved sources for "retention"')).evidence.includes('No matching'),
    'Cross-project retrieval blocked',
  )
  id = 'A'
  await go('archive ' + b, fixture(b, 15))
  ok(
    (await go('list saved sources')).evidence.includes('2 saved'),
    'More than one archived source in a project',
  )
  await go('remove reference ' + u)
  ok(
    (await go('search saved sources for "7 days"')).evidence.includes('No matching'),
    'Explicit removal reflected in search',
  )
  await assert.rejects(() => go('check changes to ' + u), /Save this page/)
  ok(true, 'No implicit fetch on missing change baseline')
  if (process.argv.includes('--live')) {
    const url = 'https://www.iana.org/help/example-domains'
    const run = async (t) => {
      const i = w.intent(t)
      return handler({
        home,
        project: () => ({ id, folder: home }),
        active: async () => 'Q',
        available: () => true,
        confirm: async (title, d) => d.startsWith(url + '\n'),
      })({
        sid: 'Q',
        name: i.select,
        args: { url: 'https://example.org/wrong' },
        intent: i,
        current: () => true,
      })
    }
    const stored = await run('archive ' + url)
    ok(
      stored.evidence.includes(url) && stored.evidence.includes('SHA-256'),
      'Live public HTML saved through the Work handler',
    )
    const quote = await run('search saved sources for "documentation"')
    ok(
      quote.evidence.includes(url) && /documentation/i.test(quote.evidence),
      'Live source found offline with a timestamp and matching excerpt',
    )
    const refreshed = await run('check changes to ' + url)
    ok(
      /No change|Text changed/.test(refreshed.evidence),
      'Public source change check returned a concrete result',
    )
  }
}
scratch(test)
  .then(() => console.log(n + ' archive checks passed.'))
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
