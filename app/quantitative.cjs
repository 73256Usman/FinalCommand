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
// How people write units, behind the name that the library knows. Only what means one thing to everybody: a ton, a calorie, a barrel, a month and a year
// have several sizes, and "nm" may be a nautical mile. The library alone reads "mb" as millibarn, "mbps" as millibit and "kmph" as 1000 miles per hour.
const UNITS = new Map(
  `millimeter mm,centimeter cm,meter m,kilometer km,micrometer um µm micron,inch in inches,foot ft feet,yard yd,mile mi,nmi nautical_mile,ly light_year lightyear,milligram mg,gram g gm,kilogram kg kilo,microgram mcg ug µg,ounce oz,pound lb,stone st,tonne t metric_ton,carat,grain
milliliter ml cc,centiliter cl,deciliter dl,liter l ltr,gallon gal,quart qt,pint pt,cup,floz fl_oz fluid_ounce,tablespoon tbsp,teaspoon tsp,acre,hectare ha,nanosecond ns,microsecond us µs,millisecond ms,second s sec,minute min,hour h hr,day d,week wk,fortnight,degree deg,radian rad
joule j,kilojoule kj,megajoule,Wh watt_hour,kWh kilowatt_hour,MWh megawatt_hour,BTU british_thermal_unit,kcal kilocalorie,watt w,milliwatt,kilowatt kw,megawatt,gigawatt gw,horsepower hp,pascal pa,hectopascal hpa,kilopascal kpa,megapascal mpa,bar,millibar mbar,psi pounds_per_square_inch,atmosphere atm,torr,mmHg,inHg
mile/hour mph,kilometer/hour kph kmh kmph km/hr,knot kt,bit,kilobit kbit,megabit mbit,gigabit gbit,terabit tbit,byte,kilobyte kb,megabyte mb meg,gigabyte gb gig,terabyte tb,petabyte pb,kilobit/second kbps,megabit/second mbps,gigabit/second gbps
hertz hz,kilohertz khz,megahertz mhz,gigahertz ghz,newton n,kilonewton,volt v,millivolt mv,kilovolt kv,ampere amp,milliampere ma milliamp`
    .split(/[,\n]/)
    .flatMap((row) => row.split(' ').map((word, _, [name]) => [word.toLowerCase().replaceAll('_', ' '), name])),
)
// Here the size of a letter decides, and some are not certain even then.
const CASED = new Map(Object.entries({ Kb: 'kilobit', Mb: 'megabit', Gb: 'gigabit', Tb: 'terabit', kBps: 'kilobyte/second', KBps: 'kilobyte/second', MBps: 'megabyte/second', GBps: 'gigabyte/second', mW: 'milliwatt', MW: 'megawatt', mJ: 'millijoule', MJ: 'megajoule', mPa: '', mHz: '', MV: '', MA: '' }))
function unit(text) {
  const s = text.trim().replaceAll('-', ' '), low = s.toLowerCase().replaceAll('metre', 'meter').replaceAll('litre', 'liter')
  const known = CASED.get(s) ?? UNITS.get(low) ?? UNITS.get(low.replace(/s$/, ''))
  if (known !== undefined) return known
  const per = s.split(/ ?\/ ?| per /i), power = /^(?:(sq|cu)(?:uare|bic)? ?(.+)|(.+?)\^?([23]))$/.exec(low), of = per.length === 2 ? /^[kmgt]b$/.test(per[0]) ? [] : per.map(unit) : power ? [unit(power[2] || power[3])] : []
  if (!of.length || !of.every((x) => /^\w+$/.test(x))) return ''
  return of[1] ? of.join('/') : `${of[0]}^${power[4] || (power[1] === 'sq' ? 2 : 3)}`
}
// Alone F and C are farad and coulomb. Beside each other or K they are temperatures.
const HEAT = new Map(Object.entries({ f: 'degF', fahrenheit: 'degF', c: 'degC', celsius: 'degC', centigrade: 'degC', k: 'kelvin', kelvin: 'kelvin' }))
const heat = (text) => HEAT.get(text.trim().toLowerCase().replace(/^(?:deg(?:rees?)?\s*|°\s*)/, ''))
const both = (x) => { const list = [x.src, x.target], warm = list.map(heat); return warm.every(Boolean) ? warm : list.map(unit) }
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
      /^(?:convert |how much is |what is |what['’]?s )?(-?(?:[1-9]\d{0,2}(?:,\d{3})+|\d{1,14})(?:\.\d{1,12})?)\s*([a-zA-Z°µ0-9/*^ -]{1,25}?) (?:to|in|into) ([a-zA-Z°µ0-9/*^ -]{1,25})$/i,
    ))
  )
    return request('convert_units', { value: m[1].replaceAll(',', ''), src: m[2], target: m[3] })
  // "How many BTU is 25 kWh" and "how many feet are in a mile". "How many files are in a folder" is something else.
  if (
    (m = s.match(
      /^how many ([a-zA-Z°µ0-9/*^ -]{1,25}?) (?:is|are|are in|are there in|in|equals?|make) (?:an? |one |(-?(?:[1-9]\d{0,2}(?:,\d{3})+|\d{1,14})(?:\.\d{1,12})?)\s*)([a-zA-Z°µ0-9/*^ -]{1,25})$/i,
    )) &&
    both({ src: m[3], target: m[1] }).every(Boolean)
  )
    return request('convert_units', { value: (m[2] || '1').replaceAll(',', ''), src: m[3], target: m[1] })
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
  if (x.name === 'convert_units') {
    const [src, target] = both(x)
    x = { ...x, src: src || x.src, target: target || x.target }
  }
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
// What the app works out by itself before the model answers, see truth.cjs: beside forty other tools a small model leaves the exact one alone and
// calculates in its head. Sums and equations have rules of their own there. "12.500 km", "1,000, 500", "1,5, 2,5" and "1 Tb" can be read in two ways.
const settles = (x, text) => (x?.name === 'convert_units' ? both(x).every(Boolean) && !/\.\d{3}$/.test(x.value) && ![x.src, x.target].some((u) => /^\s*[KMGT]b\b/.test(u)) : /^(?:cashflows|sample_stats|check_balance)$/.test(x?.name) && x.values.length > 2 && !/\d[.,]\d{3}(?!\d)/.test(text) && !(/\d,\d/.test(text) && /,\s/.test(text)))
async function settled(text, signal) {
  const x = parse(text)
  if (!settles(x, text)) return ''
  try {
    const { evidence } = await evaluate(x, { signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]), check: async () => signal.throwIfAborted() })
    if (x.name !== 'convert_units') return evidence.trim().split('\n').join('; ')
    const pair = both(x), size = /\b(?:gallon|quart|pint|cup|floz|tablespoon|teaspoon)\b/.test(pair.join(' ')) ? ' (US size)' : pair.every((u) => /byte$/.test(u)) && pair[0] !== pair[1] ? ' (1000 to each step, not 1024)' : ''
    return `${x.value} ${x.src} = ${/ = (\S+)/.exec(evidence)[1]} ${x.target}${size}`
  } catch {
    signal.throwIfAborted()
    return ''
  }
}
module.exports = { parse, descriptions, extensions, limits, labels, evaluate, unit, settles, settled }
