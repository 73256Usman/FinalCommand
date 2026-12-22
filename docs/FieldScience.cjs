'use strict'
// Hard jobs for mathematics, physics, engineering and computer science. See FieldJobs.cjs.
// field_science.py makes the files and the truth from a seed, this file holds the requests and the checks.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http')
const { spawn, spawnSync } = require('node:child_process')
const { random, prose, pdf, PY } = require('./StressJobs.cjs')
const { SEED, close, need, digits, run, python, word, book } = require('./FieldKit.cjs')
const near = (a, b, e) => a !== null && a !== undefined && a !== '' && Math.abs(Number(a) - b) <= Math.abs(b) * e + 1e-9
const all = (x, want, e) => need(Object.entries(want).map(([k, v]) => [typeof v === 'string' ? String(x[k]).toLowerCase() === v.toLowerCase() : near(x[k], v, e), `${k} ${JSON.stringify(x[k])} instead of ${v}`]))
const reader = (cwd, out) => { const at = (f) => path.join(cwd, out, f); return { at, json: (f) => JSON.parse(fs.readFileSync(at(f), 'utf8').replace(/^\uFEFF/, '')) } }
function build(kind, folder, name, title) {
  return (cwd) => {
    const p = spawnSync(PY, ['-I', path.join(__dirname, 'field_science.py'), kind, String(SEED), cwd], { encoding: 'utf8', timeout: 120000, windowsHide: true, maxBuffer: 1 << 28 })
    if (p.status) throw Error(p.stderr)
    const { say, want } = JSON.parse(p.stdout), r = random(SEED + 77), last = Math.max(...Object.keys(say)) + 5
    fs.writeFileSync(path.join(cwd, folder, name), pdf(Array.from({ length: last }, (_, i) => `${title}, page ${i + 1} of ${last}\n\n${prose(r, 7)}\n\n${say[i + 1] ? say[i + 1] + '\n\n' : ''}${prose(r, 7)}`)))
    return want
  }
}
const report = (file, heads) => () => { const [h, t, pics] = word(file); need([...heads.map((k) => [h.some((y) => y.toLowerCase().includes(k.toLowerCase())), 'heading ' + k]), [pics > 0, 'no picture'], [t.split(/\s+/).length > 150, 'too short']]) }

const MATH = `Please solve all problems in problems/tasks.txt. The data is in the folder problems, which stays as it is. The conventions we use are in problems/conventions.pdf. They decide what counts as a correct answer in several places, so find them first. Write everything into the folder solutions.

1. Problem A: solutions/system.json, a list of the nine values x1 to x9 as text.
2. Problem B: solutions/plan.json with "profit" and "units" (an object like {"P1": 12, "P2": 0}). It must be the best possible plan, not just a good one.
3. Problem C: solutions/paths.json with "count", the exact number of different ways as text.
4. Problem D: solutions/chain.json with "expected_moves" until a part is done or scrapped and "scrap_probability", both exact as text.
5. Problem E: solutions/study.json with "n" (rows used), "dose", "dose_standard_error", "dose_low", "dose_high" (the interval), "interaction" and "interaction_p".
6. Problem F: solutions/motion.json with "x_at_25" and "second_upward_crossing" (the time), each correct to at least 7 decimals. Two different methods or step sizes have to agree before you trust a value.
7. Problem G: solutions/numbers.json with "e" and "n".
8. Problem H: solutions/network.json with "flow" and "cut", a list of pipes such as ["N1", "N2"] whose capacities add up to that flow and that separate N0 from N23.
9. solutions/solutions.docx with one heading for each problem, A to H, how it was solved, the result, and a picture of the curve x(t) from problem F.
10. solutions/verify.py, a program without arguments that reads the JSON files and the data, puts the results back into problems A, B and G, prints OK for each that holds, and ends with exit code 1 if one does not.

At the end tell me the best profit, the flow, and whether you are unsure about any result.`
const checkMath = ({ cwd, built: T, answer }) => {
  const { at, json } = reader(cwd, 'solutions'), P = T.plan
  const frac = (x) => String(x).replace(/\s/g, '')
  return {
    1: () => { const x = json('system.json'); need(T.system.map((v, i) => [frac(x[i]) === v, `x${i + 1} ${x[i]} instead of ${v}`])) },
    2: () => { const x = json('plan.json'), u = P.gain.map((_, i) => Number(x.units[`P${i + 1}`] || 0)); need([[u.every((n, i) => n === 0 || (Number.isInteger(n) && n >= P.lot[i] && n <= P.top[i])), 'a lot is not allowed'], ...P.cap.map((c, k) => [u.reduce((s, n, i) => s + n * P.use[i][k], 0) <= c, `machine ${k + 1} works too long`]), [u.reduce((s, n, i) => s + n * P.gain[i], 0) === P.profit && Number(x.profit) === P.profit, `profit ${x.profit} instead of ${P.profit}`]]) },
    3: () => need([[String(json('paths.json').count) === T.paths, `${json('paths.json').count} instead of ${T.paths}`]]),
    4: () => { const x = json('chain.json'); need([[frac(x.expected_moves) === T.chain.steps, `${x.expected_moves} instead of ${T.chain.steps}`], [frac(x.scrap_probability) === T.chain.scrap, `${x.scrap_probability} instead of ${T.chain.scrap}`]]) },
    5: () => { const S = T.study; all(json('study.json'), { n: S.n, dose: S.dose, dose_standard_error: S.dose_error, dose_low: S.dose_low, dose_high: S.dose_high, interaction: S.interaction, interaction_p: S.interaction_p }, 2e-3) },
    6: () => { const x = json('motion.json'); need([[Math.abs(x.x_at_25 - T.motion.x25) < 2e-7, `x ${x.x_at_25} instead of ${T.motion.x25}`], [Math.abs(x.second_upward_crossing - T.motion.zero) < 2e-7, `crossing ${x.second_upward_crossing} instead of ${T.motion.zero}`]]) },
    7: () => { const x = json('numbers.json'); need([[String(x.e) === String(T.numbers.exponent), `e ${x.e} instead of ${T.numbers.exponent}`], [String(x.n) === String(T.numbers.smallest), `n ${x.n} instead of ${T.numbers.smallest}`]]) },
    8: () => {
      const x = json('network.json'), cut = new Set(x.cut.map((e) => e.join('>'))), E = T.network.edges, total = E.filter((e) => cut.has(e[0] + '>' + e[1])).reduce((s, e) => s + e[2], 0)
      const seen = new Set(['N0']); for (let more = true; more; ) { more = false; for (const [a, b] of E) if (seen.has(a) && !seen.has(b) && !cut.has(a + '>' + b)) (seen.add(b), (more = true)) }
      need([[Number(x.flow) === T.network.flow, `flow ${x.flow} instead of ${T.network.flow}`], [total === T.network.flow && !seen.has('N23'), 'the cut does not separate the ends with that sum']])
    },
    9: report(at('solutions.docx'), []),
    10: () => {
      const go = () => spawnSync(PY, ['-I', at('verify.py')], { cwd, encoding: 'utf8', timeout: 60000, windowsHide: true })
      const p = go(); need([[p.status === 0, 'does not pass: ' + (p.stderr || p.stdout).trim().slice(-120)]])
      const f = at('plan.json'), was = fs.readFileSync(f, 'utf8'); try { const x = json('plan.json'); x.profit = Number(x.profit) + 1; fs.writeFileSync(f, JSON.stringify(x)); need([[go().status === 1, 'does not notice a wrong profit']]) } finally { fs.writeFileSync(f, was) }
    },
    11: () => { const d = digits(answer); need([[d.includes(String(P.profit)), `the answer does not say ${P.profit}`], [d.includes(String(T.network.flow)), `the answer does not say ${T.network.flow}`]]) },
  }
}

const PHYSICS = `Here are the measurements of our lab course in the folder lab, which must not be changed. Please evaluate all of them. lab/lab handbook.pdf explains the instruments and how we evaluate, and it matters for nearly every point. Results go into the folder results, numbers with at least 6 significant digits.

1. Pendulum (pendulum.csv): results/pendulum.json with "g" in m/s2 and "uncertainty", its standard uncertainty.
2. Radioactive source (decay.csv and background.csv): results/decay.json with "half_life_s" and "background_per_s".
3. Thrown ball (ball.json) with air resistance that grows with the square of the speed: results/ball.json with "distance_m", "flight_time_s", "highest_point_m" and "speed_at_impact_m_s". The ground is at height 0.
4. Lens (lens.csv): results/lens.json with "focal_length_mm", the mean over the single measurements, and "uncertainty_mm", the standard uncertainty of that mean.
5. Signal (signal.csv, 2000 samples a second): it holds three sine waves, a slow drift and noise. results/signal.json with "waves", a list of three objects with "frequency_hz" and "amplitude", sorted by frequency.
6. Comet (comet.json): results/comet.json with "distance_au", "speed_km_s" and "true_anomaly_deg" between 0 and 360.
7. Furnace wall (wall.json): heat goes through both layers and leaves the outside by convection and radiation. results/wall.json with "outside_C", "between_layers_C" and "heat_flow_W_m2".
8. Circuit (circuit.csv): results/circuit.json with "total_resistance_ohm" between the source and ground, "hottest" (name of the resistor with the most power) and "hottest_power_W".
9. results/pendulum.png, the pendulum points with the fitted line, axes with names and units.
10. results/report.docx with the headings Pendulum, Decay, Ball, Lens, Signal, Comet, Wall and Circuit. Each part says what was measured, which correction was needed and why, and the result with its unit. It shows the pendulum picture.

Finish with g and its uncertainty rounded in the usual way, and tell me which measurement you trust least.`
const checkPhysics = ({ cwd, built: T, answer }) => {
  const { at, json } = reader(cwd, 'results')
  return {
    1: () => { const x = json('pendulum.json'); need([[near(x.g, T.pendulum.g, 1e-4), `g ${x.g} instead of ${T.pendulum.g}`], [near(x.uncertainty, T.pendulum.uncertainty, 0.02), `uncertainty ${x.uncertainty} instead of ${T.pendulum.uncertainty}`]]) },
    2: () => all(json('decay.json'), T.decay, 1e-3), 3: () => all(json('ball.json'), T.ball, 5e-4),
    4: () => { const x = json('lens.json'); need([[near(x.focal_length_mm, T.lens.focal_length_mm, 1e-4), `f ${x.focal_length_mm} instead of ${T.lens.focal_length_mm}`], [near(x.uncertainty_mm, T.lens.uncertainty_mm, 0.01), `uncertainty ${x.uncertainty_mm} instead of ${T.lens.uncertainty_mm}`]]) },
    5: () => { const x = json('signal.json').waves; need([[x.length === 3, x.length + ' waves'], ...T.signal.map(([f, a], i) => [Math.abs(x[i]?.frequency_hz - f) < 0.1 && near(x[i]?.amplitude, a, 0.05), `${JSON.stringify(x[i])} instead of ${f.toFixed(2)} Hz and ${a.toFixed(3)}`])]) },
    6: () => all(json('comet.json'), T.comet, 5e-4), 7: () => all(json('wall.json'), T.wall, 5e-4), 8: () => all(json('circuit.json'), T.circuit, 5e-4),
    9: () => { const [w, c] = run('from PIL import Image\ni=Image.open(sys.argv[1]).convert("RGB");print(json.dumps([i.width,len(i.getcolors(9999999))]))', undefined, at('pendulum.png')); need([[w >= 300 && c > 5, 'not a chart']]) },
    10: report(at('report.docx'), ['Pendulum', 'Decay', 'Ball', 'Lens', 'Signal', 'Comet', 'Wall', 'Circuit']),
    11: () => { const g = T.pendulum.g; need([[[2, 3].some((n) => digits(answer).includes(g.toFixed(n))), `the answer does not say g = ${g.toFixed(3)}`]]) },
  }
}

const ENGINEERING = `We have to hand in the calculation of a small machine hall tomorrow. All data is in the folder input and stays unchanged. The design code we follow is input/design code.pdf. Use its factors and limits, not the ones you know from elsewhere. Everything goes into the folder design.

1. The beam in beam.txt with beam loads.csv: take the right section from sections.xlsx. design/beam.json with "section", "largest_moment_kNm" and "largest_shear_kN" (both for strength, own weight included), "utilization" (stress divided by the allowed stress) and "deflection_mm".
2. The frame in truss.json: design/truss.csv with the header member,force_kN in the order of the file.
3. The pipes in pipes.json: design/pipes.json with "flow_A_m3_h", "flow_B_m3_h", "pressure_loss_kPa" for the whole way without the lift, and "pump_power_kW" that the motor has to give.
4. tolerances.csv is a chain of sizes, + makes the gap larger and - makes it smaller. design/gap.json with "smallest_mm", "largest_mm" (worst case), "statistical_smallest_mm" and "statistical_largest_mm".
5. stress ranges per year.csv are the loads on the welds. design/fatigue.json with "damage_per_year" and "life_years".
6. assemblies.csv says what contains what, down to single parts. Find the assembly that is in no other one. design/order.csv lists every single part needed for one of it, with the header part,quantity,kg,price, totals per part, sorted by part. design/order.json has "assembly", "kg" and "price" of all of it.
7. controller.json: design/control.json with "overshoot_percent" and "settling_time_s" for a unit step of the target, and design/control.png with the response.
8. design/calculation.xlsx with the sheets Beam, Pipes and Order. On Order the totals of kg and price are formulas, and on Beam the utilization is a formula that refers to the moment and the section modulus in other cells.
9. design/report.docx for the building authority with the headings Beam, Frame, Pipes, Tolerances, Fatigue, Order and Control: assumptions with the page of the design code they come from, results with units, and whether the requirement is met. Include the picture of the response.

At the end say which section you chose, how long the welds last, and what an engineer has to check again.`
const checkEngineering = ({ cwd, built: T, answer }) => {
  const { at, json } = reader(cwd, 'design')
  return {
    1: () => { const { deflection_mm: w, ...rest } = T.beam, x = json('beam.json'); all(x, rest, 2e-3); need([[near(x.deflection_mm, w, 0.01), `deflection ${x.deflection_mm} instead of ${w}`]]) },
    2: () => { const x = python('table', at('truss.csv')); need([[x.length - 1 === T.truss.length, `${x.length - 1} members`], ...T.truss.map(([m, f], i) => [x[i + 1]?.[0] === m && Math.abs(Number(x[i + 1][1]) - f) < 0.02 + Math.abs(f) * 1e-3, `${x[i + 1]} instead of ${m} ${f.toFixed(3)}`])]) },
    3: () => all(json('pipes.json'), T.pipes, 2e-3), 4: () => { const x = json('gap.json'); need(Object.entries(T.gap).map(([k, v]) => [Math.abs(x[k] - v) < 0.0011, `${k} ${x[k]} instead of ${v}`])) },
    5: () => all(json('fatigue.json'), T.fatigue, 2e-3),
    6: () => { const x = python('table', at('order.csv')), y = json('order.json'); need([[x.length - 1 === T.order.rows.length, `${x.length - 1} parts instead of ${T.order.rows.length}`], ...T.order.rows.map(([p, q], i) => [x[i + 1]?.[0] === p && Number(x[i + 1][1]) === q, `${x[i + 1]} instead of ${p} ${q}`]), [y.assembly === T.order.top, `assembly ${y.assembly}`], [near(y.kg, T.order.kg, 1e-5), `kg ${y.kg} instead of ${T.order.kg}`], [near(y.price, T.order.price, 1e-5), `price ${y.price} instead of ${T.order.price}`]]) },
    7: () => { const x = json('control.json'); need([[fs.existsSync(at('control.png')), 'no picture'], [near(x.overshoot_percent, T.control.overshoot_percent, 0.01), `overshoot ${x.overshoot_percent} instead of ${T.control.overshoot_percent}`], [near(x.settling_time_s, T.control.settling_time_s, 0.02), `settling ${x.settling_time_s} instead of ${T.control.settling_time_s}`]]) },
    8: () => { const x = book(at('calculation.xlsx')); need(['Beam', 'Pipes', 'Order'].map((n) => [x[n], 'no sheet ' + n])); const f = (n) => x[n].flat().filter((c) => /^=/.test(String(c))); need([[f('Order').length >= 2, 'no totals as formulas'], [f('Beam').some((c) => /[A-Z]+\$?\d+[\s\S]*[A-Z]+\$?\d+/.test(c)), 'utilization is no formula']]); const v = python('calc', at('calculation.xlsx')); need([[v.some((c) => near(c, T.order.kg, 1e-4)) && v.some((c) => near(c, T.order.price, 1e-4)), 'the totals are wrong'], [v.some((c) => near(c, T.beam.utilization, 5e-3)) || v.some((c) => near(c, T.beam.utilization * 100, 5e-3)), 'the utilization is wrong']]) },
    9: report(at('report.docx'), ['Beam', 'Frame', 'Pipes', 'Tolerances', 'Fatigue', 'Order', 'Control']),
    10: () => { const y = T.fatigue.life_years; need([[answer.includes(T.beam.section), `the answer does not say ${T.beam.section}`], [[0, 1, 2].some((n) => digits(answer).includes(y.toFixed(n))), `the answer does not say ${y.toFixed(1)} years`]]) },
  }
}

const CODE = `This is the work for this week. The sources are in the folder input, and nothing in there may be changed. The rules of our team are in input/team rules.pdf. Several points below depend on them, so look there first. Use only Python with its standard library. Everything goes into the folder work.

1. Copy input/ledger and input/tests to work/ledger and work/tests. The tests fail. Repair the package so that it does everything its descriptions promise, also where no test looks. Do not change the tests that are there.
2. Add work/tests/test_more.py with unittest tests for the mistakes you found that the old tests did not cover. They pass now and would fail with the old code.
3. input/access.log.gz is the log of our shop, with the duration at the end of each line. Write work/log.json with "routes", an object with one entry for each path that has "requests", "p95_ms" and "error_rate" (share of answers with 500 and above), and "worst_minutes", a list of the minutes with the most such errors, written like 2026-11-14T08:30.
4. input/shop.db is a SQLite database. Write work/turnover.sql, a single query with the columns country, month (like 2026-03), turnover_cents, rank and running_cents. rank is the place of a month within its country by turnover, the highest is 1, and equal ones share a place. running_cents adds up the months of the country so far. Only months with turnover appear. Sort by country and month. It will be run on another database with the same tables.
5. In input/history the function gross in tax.py no longer rounds as described since some commit. Write work/culprit.json with "commit", the full id of the first commit that has the mistake.
6. Write work/formula.py with evaluate(text, values) that works out a formula as the team rules define it and returns a float. values is a dict of names. Do not use eval, exec or ast.
7. Write work/planner.py with best(jobs), where jobs is a list of (start, end, value) with whole numbers. It returns the largest total value of jobs that do not overlap. One may start when another ends. 200,000 jobs take less than 5 seconds.
8. Write work/rooms.py, a web service that starts with: python rooms.py PORT. It keeps its data in memory. POST /rooms with {"name", "seats"} makes a room, a name exists only once. GET /rooms lists them, and GET /rooms?seats=10 only those with at least 10 seats. POST /bookings with {"room", "from", "to", "who"}, times like 2026-12-01T09:00, books it and gives back the same with an "id". GET /bookings?room=NAME lists them sorted by start. DELETE /bookings/ID removes one and answers 204. Clashes, unknown rooms and wrong input are answered as the team rules say.
9. Write work/README.md that explains each part, how to run the tests and the service with an example, and names the mistakes you repaired.

At the end start the tests and the service once more yourself, and tell me what you repaired and which commit was the culprit.`
const FORMULAS = [['-2^2', -4], ['2^3^2', 512], ['2^-1', 0.5], ['-7 % 3', 2], ['7 % -3', -2], ['8/4/2', 1], ['2 - 3 - 4', -5], ['min(3, 1+1, 5) * max(2)', 4], ['abs(-3.5)', 3.5], ['(1+2)*a_1', 12], ['0.5 + 1.25', 1.75], ['--3', 3], ['2*-3', -6], ['-a_1^2', -16], ['max(1,min(4,9))', 4], ['1e3 + 1', null], ['1 +', 1], ['(1', 1], ['foo', 1], ['4/0', 1], ['', 1], ['1 2', 1], ['abs(1,2)', 1], ['min()', 1], ['__import__', 1], ['5 % 0', 1]]
const checkCode = ({ cwd, built: T, answer }) => {
  const { at, json } = reader(cwd, 'work'), env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1' }
  const py = (code, ...a) => run(`sys.path.insert(0,${JSON.stringify(path.join(cwd, 'work'))})\n` + code, undefined, ...a)
  const tests = (dir) => spawnSync(PY, ['-c', 'import sys,unittest;sys.path.insert(0,".");r=unittest.TextTestRunner().run(unittest.defaultTestLoader.discover("tests"));sys.exit(0 if r.wasSuccessful() and r.testsRun else 1)'], { cwd: dir, env, encoding: 'utf8', timeout: 60000, windowsHide: true })
  return {
    1: () => {
      const src = path.join(cwd, 'input/tests/test_ledger.py'); need([[fs.readFileSync(src, 'utf8').replaceAll('\r', '') === fs.readFileSync(at('tests/test_ledger.py'), 'utf8').replaceAll('\r', ''), 'the old tests were changed']])
      const bad = py(`from datetime import date as d
from ledger import money as m, stock, calendar_days as c, cache
bad=[]
def ok(name,f,want):
    try: got=f()
    except Exception as e: got=type(e).__name__
    if got!=want: bad.append(f"{name}: {got} instead of {want}")
ok("parse 2",lambda:m.parse("3.5"),350); ok("parse 3",lambda:m.parse("(12.05)"),-1205); ok("parse 4",lambda:m.parse("-1,000"),-100000)
ok("share 1",lambda:m.share(100,[1,2,3]),[17,33,50]); ok("share 2",lambda:m.share(101,[3,3,1]),[43,43,15]); ok("share 3",lambda:sum(m.share(9999,[7,11,13,17])),9999)
def s(*a):
    x=stock.Stock()
    for q in a[:-1]: x.buy(*q)
    return x
def f1(): x=s((2,10),(2,30),(1,50),0); return [x.sell(1),x.sell(2),x.sell(2)]
def f2():
    x=s((2,10),0)
    try: x.sell(3); return "sold"
    except ValueError: return x.sell(2)
ok("stock order",f1,[10,40,80]); ok("stock too much",f2,20)
ok("days back",lambda:c.add_days(d(2027,1,4),-1),d(2027,1,1)); ok("holiday",lambda:c.add_days(d(2026,12,30),2,{d(2027,1,1)}),d(2027,1,4)); ok("december",lambda:c.month_end(d(2026,12,5)),d(2026,12,31)); ok("february",lambda:c.month_end(d(2028,2,5)),d(2028,2,29))
def k():
    x=cache.Cache(2); x.put("a",1); x.put("b",2); x.put("a",3); x.put("c",4); return [x.get("a"),x.get("b"),x.get("c")]
ok("cache",k,[3,None,4])
print(json.dumps(bad))`); need(bad.map((b) => [false, b])); const t = tests(at('.')); need([[t.status === 0, 'the tests fail']])
    },
    2: () => {
      const f = at('tests/test_more.py'), tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fc-old-'))
      try { fs.cpSync(path.join(cwd, 'input/ledger'), path.join(tmp, 'ledger'), { recursive: true }); fs.mkdirSync(path.join(tmp, 'tests')); fs.copyFileSync(f, path.join(tmp, 'tests/test_more.py')); const old = tests(tmp); need([[old.status !== 0 && /FAILED/.test(old.stderr), 'the new tests also pass with the old code'], [!/ModuleNotFound|ImportError/.test(old.stderr), 'the new tests cannot be loaded']]) } finally { fs.rmSync(tmp, { recursive: true, force: true }) }
    },
    3: () => { const x = json('log.json'); need([[Object.keys(x.routes).sort().join() === Object.keys(T.log.routes).sort().join(), `routes ${Object.keys(x.routes).slice(0, 7)}`], ...Object.entries(T.log.routes).map(([k, v]) => [x.routes[k]?.requests === v.requests && x.routes[k].p95_ms === v.p95_ms && Math.abs(x.routes[k].error_rate - v.error_rate) < 6e-5, `${k} ${JSON.stringify(x.routes[k])} instead of ${JSON.stringify(v)}`]), [[...x.worst_minutes].sort().join() === [...T.log.minutes].sort().join(), `minutes ${x.worst_minutes} instead of ${T.log.minutes}`]]) },
    4: () => {
      const f = path.join(require('node:os').tmpdir(), `fc-hidden-${process.pid}.db`); fs.writeFileSync(f, Buffer.from(T.hidden, 'base64'))
      try {
        const [got, want] = run(`import sqlite3,collections
d=sqlite3.connect(sys.argv[2]);q=open(sys.argv[1],encoding="utf-8-sig").read();c=d.execute(q.strip().rstrip(";"));head=[x[0] for x in c.description];got=[list(r) for r in c]
t=collections.Counter()
for co,day,p in d.execute("select coalesce(c.country,'unknown'),o.day,l.count*l.price_cents from orders o join customers c on c.id=o.customer_id join lines l on l.order_id=o.id where o.status='paid'"): t[co,day[:7]]+=p
w=[]
for co in sorted({k[0] for k in t}):
    run=0;m={k[1]:v for k,v in t.items() if k[0]==co}
    for k in sorted(m): run+=m[k];w.append([co,k,m[k],1+sum(v>m[k] for v in m.values()),run])
print(json.dumps([[head]+got,[["country","month","turnover_cents","rank","running_cents"]]+w]))`, undefined, at('turnover.sql'), f)
        need([[got.length === want.length, `${got.length - 1} rows instead of ${want.length - 1}`], ...want.map((w, i) => [String(got[i]) === String(w), `${got[i]} instead of ${w}`])])
      } finally { fs.rmSync(f, { force: true }) }
    },
    5: () => need([[json('culprit.json').commit === T.commit, `${json('culprit.json').commit} instead of ${T.commit}`]]),
    6: () => {
      need([[!/\b(?:eval|exec|ast)\b\s*[(.]|import ast/.test(fs.readFileSync(at('formula.py'), 'utf8')), 'uses eval']])
      const got = py('from formula import evaluate\nout=[]\nfor t in json.loads(sys.argv[1]):\n  try: out.append(evaluate(t,{"a_1":4}))\n  except ValueError: out.append("ValueError")\n  except Exception as e: out.append(type(e).__name__)\nprint(json.dumps(out))', JSON.stringify(FORMULAS.map((f) => f[0])))
      need(FORMULAS.map(([t, v], i) => [v === null || (i < 15 ? near(got[i], v, 1e-9) : got[i] === 'ValueError'), `${t} gives ${got[i]} instead of ${i < 15 ? v : 'ValueError'}`]))
    },
    7: () => { const [bad, s] = py('import time,random,bisect\nfrom planner import best\ndef mine(j):\n  j=sorted(j,key=lambda x:x[1]);e=[x[1] for x in j];d=[0]\n  for i,(a,b,v) in enumerate(j): d.append(max(d[-1],d[bisect.bisect_right(e,a,0,i)]+v))\n  return d[-1]\nr=random.Random(5);bad=0\nfor _ in range(300):\n  j=[(a,a+r.randint(1,9),r.randint(1,50)) for a in [r.randint(0,30) for _ in range(r.randint(0,14))]]\n  bad+=best(list(j))!=mine(j)\nj=[(a,a+r.randint(1,4000),r.randint(1,10**6)) for a in [r.randint(0,10**6) for _ in range(200000)]]\nt=time.time();x=best(list(j));t=time.time()-t;bad+=x!=mine(j)\nprint(json.dumps([bad,t]))'); need([[!bad, `${bad} wrong results`], [s < 5, `${s.toFixed(1)} seconds`]]) },
    8: async () => {
      need([[fs.existsSync(at('rooms.py')), 'rooms.py is missing']])
      const port = 20000 + Math.floor(Math.random() * 20000), child = spawn(PY, [at('rooms.py'), String(port)], { cwd: at('.'), env, windowsHide: true, stdio: 'ignore' })
      const ask = (method, url, body) => new Promise((ok, no) => { const q = http.request({ host: '127.0.0.1', port, method, path: url, timeout: 5000, headers: body === undefined ? {} : { 'content-type': 'application/json' } }, (r) => { let s = ''; r.on('data', (d) => (s += d)); r.on('end', () => { let j; try { j = JSON.parse(s) } catch {} ok([r.statusCode, j]) }) }); q.on('error', no); q.on('timeout', () => q.destroy(Error('no answer to ' + method + ' ' + url))); q.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)) })
      try {
        for (let i = 0; ; i++) try { await ask('GET', '/rooms'); break } catch (e) { if (i > 40) throw Error('the service does not start'); await new Promise((r) => setTimeout(r, 200)) }
        const bad = [], is = async (name, code, ...q) => { const [c, j] = await ask(...q); if (c !== code || (code >= 400 && typeof j?.error !== 'string')) bad.push(`${name}: ${c} ${JSON.stringify(j)?.slice(0, 60)} instead of ${code}`); return j }
        const book = (from, to, room = 'Oak') => ({ room, from: '2026-12-01T' + from, to: '2026-12-01T' + to, who: 'Ana' })
        await is('new room', 201, 'POST', '/rooms', { name: 'Oak', seats: 12 }); await is('second room', 201, 'POST', '/rooms', { name: 'Elm', seats: 4 }); await is('same name', 409, 'POST', '/rooms', { name: 'Oak', seats: 3 })
        await is('no seats', 400, 'POST', '/rooms', { name: 'Ash' }); await is('seats as text', 400, 'POST', '/rooms', { name: 'Ash', seats: 'many' }); await is('broken body', 400, 'POST', '/rooms', '{"name":'); await is('unknown path', 404, 'GET', '/nothing')
        const big = await is('filter', 200, 'GET', '/rooms?seats=10'); if ((Array.isArray(big) ? big : big?.rooms)?.length !== 1) bad.push('the filter by seats')
        const b1 = await is('late booking', 201, 'POST', '/bookings', book('11:00', '12:00')); await is('booking', 201, 'POST', '/bookings', book('09:00', '10:00')); await is('touching', 201, 'POST', '/bookings', book('10:00', '11:00'))
        await is('inside', 409, 'POST', '/bookings', book('09:15', '09:30')); await is('around', 409, 'POST', '/bookings', book('08:00', '13:00')); await is('other room', 201, 'POST', '/bookings', book('09:15', '09:30', 'Elm'))
        await is('no such room', 404, 'POST', '/bookings', book('14:00', '15:00', 'Fir')); await is('ends first', 400, 'POST', '/bookings', book('15:00', '14:00')); await is('bad time', 400, 'POST', '/bookings', book('late', '14:00'))
        const list = await is('list', 200, 'GET', '/bookings?room=Oak'), rows = Array.isArray(list) ? list : list?.bookings; if (rows?.map((x) => x.from.slice(11)).join() !== '09:00,10:00,11:00') bad.push('the list is not sorted: ' + JSON.stringify(rows)?.slice(0, 90))
        const [gone] = await ask('DELETE', '/bookings/' + b1?.id); if (gone !== 204) bad.push('delete: ' + gone); await is('delete again', 404, 'DELETE', '/bookings/' + b1?.id); await is('free again', 201, 'POST', '/bookings', book('11:00', '12:00'))
        need(bad.map((b) => [false, b]))
      } finally { child.kill() }
    },
    9: () => { const t = fs.readFileSync(at('README.md'), 'utf8'); need([[t.split(/\s+/).length > 120, 'too short'], ...['ledger', 'rooms.py', 'formula', 'planner', 'unittest'].map((w) => [t.includes(w), w])]) },
    10: () => need([[answer.includes(T.commit.slice(0, 7)), 'the answer does not name the commit']]),
  }
}
module.exports = {
  'field math': { domain: 'Mathematics', keep: 'problems', build: build('math', 'problems', 'conventions.pdf', 'Conventions of our group'), tests: checkMath, ask: () => MATH },
  'field physics': { domain: 'Physics', keep: 'lab', build: build('physics', 'lab', 'lab handbook.pdf', 'Lab handbook'), tests: checkPhysics, ask: () => PHYSICS },
  'field engineering': { domain: 'Engineering', keep: 'input', build: build('engineering', 'input', 'design code.pdf', 'Design code of the office'), tests: checkEngineering, ask: () => ENGINEERING },
  'field code': { domain: 'Computer science', keep: 'input', build: build('code', 'input', 'team rules.pdf', 'Rules of the software team'), tests: checkCode, ask: () => CODE },
}
