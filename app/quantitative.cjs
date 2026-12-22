'use strict'
const path = require('node:path')
const descriptions = {
  calculate_exact: 'Evaluate a numeric expression with decimal or rational arithmetic. No scripts.',
  solve_equation: 'Solve a linear or quadratic equation in x and check each real solution.',
  convert_units: 'Convert compatible engineering units. Reject inconsistent dimensions.',
  cashflows: 'Compute NPV or IRR for explicit periodic cash flows. The first amount is at time zero.',
  sample_stats: 'Compute count, mean, median and sample standard deviation from a list.',
  simulate_normal: 'Simulate a normal distribution with a fixed seed and explicit parameters.',
  check_ledger: 'Check per-entry debit and credit totals and currencies in an accounting CSV.',
  check_invoices: 'Find repeated invoice keys in a named local CSV without changing it.',
  check_balance: 'Compare assets against liabilities and equity using explicit amounts.',
  check_workbook: 'Check a local XLSX for error cells and recalculate supported arithmetic formulas.',
  analyze_model:
    'Run a local, structured math, scheduling or engineering scenario in JSON. No executable input.',
}
const extensions = {
  check_ledger: /\.csv$/i,
  check_invoices: /\.csv$/i,
  check_workbook: /\.xlsx$/i,
  analyze_model: /\.json$/i,
}
const limits = { check_ledger: 6, check_invoices: 6, check_workbook: 6, analyze_model: 1 }
const labels = {
  calculate_exact: 'Calculation',
  solve_equation: 'Verified real solutions',
  convert_units: 'Unit conversion',
  cashflows: 'Periodic cash flows',
  sample_stats: 'Sample statistics',
  simulate_normal: 'Simulation',
  check_ledger: 'Journal check',
  check_balance: 'Balance sheet check',
  check_invoices: 'Invoice review',
  check_workbook: 'Workbook checks',
  analyze_model: 'Scenario result',
}
function parse(text) {
  if (typeof text !== 'string' || text.length > 450 || /[\n\r\x00-\x1f]/.test(text)) return
  const s = text
    .replace(/[“”]/g, '"')
    .trim()
    .replace(/^(?:hey[ ,]+)?(?:(?:can (?:u|you)|could (?:u|you)|pls|please) )?/i, '')
    .replace(/[?!]+$/, '')
    .replace(/ (?:pls|please)$/i, '')
    .trim()
  let m
  const request = (name, values = {}) => ({ name, ...values })
  if (
    (m = s.match(
      /^(?:calculate|calc|compute|evaluate|what is|what['’]?s|whats|work out)\s+([0-9.+*/^() \-]{1,140})$/i,
    )) &&
    /\d/.test(m[1])
  )
    return request('calculate_exact', { expr: m[1] })
  if ((m = s.match(/^solve(?: for x)?\s+([0-9x.+*/^() \-]{1,80}=[0-9x.+*/^() \-]{1,80})$/i)))
    return request('solve_equation', { expr: m[1].toLowerCase() })
  if (
    (m = s.match(
      /^(?:convert |how much is |what is |what['’]?s )?(-?\d{1,14}(?:\.\d{1,12})?)\s*([a-zA-Z°µ0-9/*^ -]{1,25}?) (?:to|in|into) ([a-zA-Z°µ0-9/*^ -]{1,25})$/i,
    ))
  )
    return request('convert_units', { value: m[1], src: m[2], target: m[3] })
  if (
    (m = s.match(
      /^(?:(?:calculate|compute|find|check) (?:the )?)?(npv|irr|stats|statistics)(?: (?:at )?(-?\d+(?:\.\d+)?)%)?(?: for| of)?[: ]+(-?[\d., \-]+)$/i,
    ))
  ) {
    const kind = m[1].toLowerCase()
    const values = m[3].split(',').map((x) => x.trim())
    if (
      values.length >= 2 &&
      values.every((n) => /^-?\d{1,16}(?:\.\d{1,10})?$/.test(n)) &&
      (kind === 'npv') === Boolean(m[2])
    )
      return request(kind.startsWith('stat') ? 'sample_stats' : 'cashflows', { kind, rate: m[2], values })
  }
  if (
    (m = s.match(
      /^(?:run |simulate )(?:a )?(?:normal|normal simulation) (?:mean )?(-?\d+(?:\.\d+)?)(?:[, ]+)(?:sd |std |sigma )?(\d+(?:\.\d+)?)(?:[, ]+)(?:samples |n )?(\d{3,6})(?: draws| samples)?$/i,
    ))
  )
    return request('simulate_normal', { mean: m[1], sd: m[2], count: Number(m[3]) })
  if (
    (m = s.match(
      /^(?:check |verify )?(?:balance )?assets (-?[\d.]+),? liabilities (-?[\d.]+),? equity (-?[\d.]+)$/i,
    ))
  )
    return request('check_balance', { values: m.slice(1) })
  if (
    (m = s.match(
      /^(?:check|review|audit|analyze|analyse|test|run|reconcile|verify) (?:the )?(?:(ledger|invoices|workbook|scenario|model|formulas) (?:in )?)?"?([\p{L}\p{N}_][\p{L}\p{N} ._\/\\-]{0,112}\.(?:xlsx|csv|json))"?$/iu,
    ))
  ) {
    const file = m[2],
      kind = (m[1] || '').toLowerCase()
    if (/(?:passw|credential|cookie|secret|private|token|keychain|vault)|(?:^|[\\/])\./i.test(file)) return
    const name =
      {
        ledger: 'check_ledger',
        invoices: 'check_invoices',
        workbook: 'check_workbook',
        formulas: 'check_workbook',
        scenario: 'analyze_model',
        model: 'analyze_model',
      }[kind] ||
      (/(?:^|\/)ledger\.csv$/i.test(file)
        ? 'check_ledger'
        : /(?:^|\/)invoices\.csv$/i.test(file)
          ? 'check_invoices'
          : null)
    if (name && extensions[name].test(file)) return request(name, { file })
  }
}
async function evaluate(x, opts) {
  if (x.file) return require('./research.cjs').examine(x, opts.folder, opts)
  const bridge = require('./pro-bridge.cjs')
  return bridge.scratch(async (dir) => {
    await opts.check()
    const out = await bridge.local(
      dir,
      path.resolve(__dirname, '../runtime/python/python.exe'),
      ['-I', '-B', '-m', 'fc_science'],
      { signal: opts.signal, timeout: 85000, input: JSON.stringify(x) },
    )
    await opts.check()
    if (out.error) throw Error(out.error)
    if (!out.lines?.length) throw Error('No verified calculation was returned.')
    return { label: labels[x.name], evidence: out.lines.join('\n'), observed: new Date().toISOString() }
  })
}
module.exports = { parse, descriptions, extensions, limits, labels, evaluate }
