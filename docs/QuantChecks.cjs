'use strict'
const path = require('node:path'),
  fs = require('node:fs'),
  cp = require('node:child_process'),
  assert = require('node:assert/strict')
const { scratch } = require('../app/pro-bridge.cjs'),
  { handler } = require('../app/work-actions.cjs'),
  { route } = require('../app/routing.cjs'),
  work = require('../app/work-connectors.cjs'),
  q = require('../app/quantitative.cjs')
let n = 0
function ok(v, text) {
  assert.ok(v, text)
  console.log('PASS  ' + text)
  n++
}
// The unified tools replace these older routes whenever both are present.
const unified = ['research_web', 'doc_analytics', 'git_ops']
async function test(folder) {
  const home = path.join(folder, 'home')
  const put = (f, s) => fs.writeFileSync(path.join(folder, f), s)
  const run = async (text, allow = true) => {
    const turn = require('../app/tool-safety.cjs').turn(),
      body = {
        messages: [
          { role: 'system', content: 'system' },
          { role: 'user', content: text },
        ],
        tools: [...work.names.filter((n) => !unified.includes(n)), 'read', 'write', 'pwsh'].map((name) => ({ function: { name } })),
      }
    route(body, 'work', '', turn)
    const intent = turn.integrationIntent
    assert.ok(
      intent?.extension &&
        q.descriptions[intent.select] &&
        body.tools?.length === 1 &&
        body.tools[0].function.name === intent.select &&
        body.tool_choice === 'required',
      'Routing ' + text + ' to ' + intent?.select,
    )
    let approval = 0
    const out = await handler({
      home,
      project: () => ({ id: 'test', folder }),
      active: async () => 'QA',
      available: () => true,
      confirm: async () => {
        approval++
        return allow
      },
    })({ sid: 'QA', name: intent.select, args: { value: 'wrong' }, intent, current: () => true })
    assert(approval === (intent.extension.file ? 1 : 0))
    if (intent.extension.file) assert(out.source?.sha256.length === 64)
    return out.evidence
  }
  async function good(s, re) {
    const result = await run(s)
    ok(re.test(result), s + ' · ' + result.split('\n').slice(0, 2).join(' · ').slice(0, 134))
    return result
  }
  async function bad(s, re) {
    await assert.rejects(() => run(s), re)
    ok(true, 'Rejected ' + s)
  }
  await good('hey can u calculate (0.1 + 0.2) * 10', /= 3$/)
  await good("what's -5 * -(4-7)", /= -15$/)
  await good('calc 1/3 + 1/6', /= 1\/2/)
  await good('calculate 2^10', /= 1024$/)
  await bad('calculate 1/0', /nonzero/)
  await bad('calculate 9^999', /input|values/)
  await good('calculate 1500*1.07^30', /≈ 11418\.38/)
  await bad('calculate 2^401', /up to 400/)
  await bad('calculate 1.005^360', /too long/)
  await good('convert 100 F to C', /= 37\.777/)
  await good('convert 20 °C to F', /= 68/)
  await good('convert 300 K to celsius', /= 26\.85/)
  await good('convert 1 F to mF', /= 1000 /)
  await good('solve x^2 - 5*x + 6 = 0', /x = 2[\s\S]*x = 3/)
  await good('solve 2x+3=7', /x = 2/)
  await good('solve x^2+4=0', /No real/)
  await good('convert 72 km/h to m/s', /= 20 /)
  await good('convert 32 degF to degC', /= (?:0|-?[0-9.]+e-1[23456]) /)
  await bad('convert 12 kg to m', /Incompatible/)
  await good('npv at 10% for -100, 55, 60.5', /NPV · 0\.00/)
  await good('irr for -100, 110', /IRR · 10%/)
  await bad('irr for -100, 220, -120', /sign change/)
  await good('stats for 1, 2, 3', /mean 2.*median 2[\s\S]*deviation 1/)
  const sim = await good(
    'simulate normal mean 10 sd 2 samples 100000',
    /p5 6\..*p50 (?:9\.9|10\.0).*p95 13\./,
  )
  ok(sim === (await run('simulate normal mean 10 sd 2 samples 100000')), 'Repeatable 100,000-draw simulation')
  await good('check assets 100 liabilities 20 equity 80', /^Balanced/)
  await good('check assets 100 liabilities 20 equity 80.01', /Difference -0\.01/)
  put('ledger.csv', 'entry,debit,credit,currency\nA,10.10,,USD\nA,,10.10,USD\nB,10,,EUR\nB,,10,USD\n')
  await good('check ledger.csv', /3 journal groups.*2 unbalanced/)
  put('ledger.csv', 'entry,debit,credit,currency\nZ,0.10,,USD\nZ,0.20,,USD\nZ,,0.30,USD\n')
  await good('audit ledger.csv', /1 journal groups.*0 unbalanced/)
  put('ledger.csv', 'entry,debit,credit,currency\nZ,0.00001,,USD\n')
  await bad('check ledger.csv', /decimal/)
  put(
    'invoices.csv',
    'vendor,invoice,currency,amount\nCompany A,ABC,USD,2\ncompany A,abc,USD,6\nCompany B,ABC,USD,3\n',
  )
  await good('review invoices.csv', /1 repeated[\s\S]*Rows 2, 3/)
  await assert.rejects(() => run('review invoices.csv', false), /Cancelled/)
  ok(true, 'Decline stops local invoice review')
  const py = path.resolve(__dirname, '../runtime/python/python.exe')
  const p = cp.spawnSync(
    py,
    [
      '-I',
      '-B',
      '-c',
      'import openpyxl as x; w=x.Workbook();s=w.active;s.append([4,5,"=A1+B1","=SUM(A1:B1)","=1/0","=G1","=F1","=ABS(A1)","#REF!"]);w.save("example.xlsx")',
    ],
    { cwd: folder, windowsHide: true, encoding: 'utf8', timeout: 18000 },
  )
  assert.equal(p.status, 0, p.stderr)
  await good('check workbook example.xlsx', /2 recalculated · 4 errors · 1 unverified[\s\S]*D1 = 9/)
  for (const [data, re] of [
    [
      {
        type: 'linear',
        A: [
          [2, 1],
          [1, 2],
        ],
        b: [5, 4],
      },
      /solution 2, 1/,
    ],
    [
      {
        type: 'allocation',
        profit: [3, 2],
        requirements: [
          [1, 1],
          [1, 0],
        ],
        available: [4, 2],
      },
      /Maximum 10/,
    ],
    [
      {
        type: 'schedule',
        durations: [2, 6, 5],
        before: [
          [0, 1],
          [0, 2],
        ],
      },
      /Minimum duration 8/,
    ],
    [{ type: 'decay', initial: 100, rate: 0.1, duration: 10 }, /36.7879/],
    [{ type: 'mesh', dimensions: [2, 3, 4] }, /volume 24.*area 52/],
  ]) {
    put('plan.json', JSON.stringify(data))
    await good('run scenario plan.json', re)
  }
  put(
    'plan.json',
    JSON.stringify({
      type: 'linear',
      A: [
        [1, 1],
        [1, 1],
      ],
      b: [4, 1],
    }),
  )
  await bad('run scenario plan.json', /ill-conditioned/)
  put(
    'plan.json',
    JSON.stringify({
      type: 'schedule',
      durations: [1, 2],
      before: [
        [0, 1],
        [1, 0],
      ],
    }),
  )
  await bad('run scenario plan.json', /infeasible/)
  for (const text of [
    'calc __import__("os")',
    'solve x + eval(foo) = 0',
    'do not check ledger.csv',
    'if i run scenario plan.json',
    'convert 5 kg to m; test',
    'run scenario ../plan.json',
    'IRR for 3, xyz',
    'calc 6 and save a file',
  ])
    ok(!q.parse(text), 'No automatic route for ' + text)
}
scratch(test)
  .then(() => console.log(n + ' quantitative checks passed.'))
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
