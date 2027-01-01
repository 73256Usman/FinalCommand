'use strict'
// Calculations in words. The model only writes down how to calculate, in a form that leaves no room for
// anything else. The app does the arithmetic. Sums inside a finished answer are recalculated as well.
const DAY = 86400000
const FUNCTIONS = {
  sqrt: Math.sqrt, ln: Math.log, log10: Math.log10, exp: Math.exp, abs: Math.abs, floor: Math.floor, ceil: Math.ceil,
  round: (x, d = 0) => Math.round((x + Number.EPSILON) * 10 ** d) / 10 ** d, min: Math.min, max: Math.max,
  // Amounts one period apart, the first one today.
  npv: (rate, ...flows) => flows.reduce((s, x, i) => s + x / (1 + rate) ** i, 0),
  irr: (...flows) => {
    // With more than one change of the sign there can be several such rates.
    if (flows.filter((x) => x).filter((x, i, all) => i && x < 0 !== all[i - 1] < 0).length !== 1) throw Error('no single rate')
    let low = -0.99, high = 100
    for (let i = 0; i < 200; i++) { const mid = (low + high) / 2; if (FUNCTIONS.npv(mid, ...flows) > 0 === FUNCTIONS.npv(low, ...flows) > 0) low = mid; else high = mid }
    if (high > 99.9 || low < -0.98) throw Error('no rate')
    return low
  },
}
const date = (s) => {
  const t = Date.parse(s + 'T00:00:00Z')
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== s) throw Error('date')
  return t
}
// Evaluates one expression with names from earlier lines. "wide" also returns how far rounded inputs can move the result.
function evaluate(source, names = {}) {
  let alone
  const parts = source.match(/\d{4}-\d{2}-\d{2}|\d(?:[\d,]*\d)?(?:\.\d+)?|\.\d+|[a-z_][a-z_0-9]*|[()+\-*/^,%]/gi) || []
  if (parts.join('') !== source.replace(/\s+/g, '')) throw Error('unreadable')
  let at = 0
  const take = (x) => { if (parts[at++] !== x) throw Error('expected ' + x) }
  const atom = () => {
    const p = parts[at++]
    if (p === undefined) throw Error('end')
    if (p === '-') return -power()
    if (p === '+') return power()
    if (p === '(') { const v = sum(); take(')'); return v }
    if (/^\d{4}-\d{2}-\d{2}$/.test(p)) return { date: date(p) }
    if (/^[\d.]/.test(p)) return Number(p.replaceAll(',', ''))
    if (parts[at] === '(') {
      at++
      const args = [sum()]
      while (parts[at] === ',') { at++; args.push(sum()) }
      take(')')
      if (p === 'days') return Math.round((args[1].date - args[0].date) / DAY)
      if (p === 'add_days') return { date: args[0].date + args[1] * DAY }
      if (!Object.hasOwn(FUNCTIONS, p)) throw Error('function')
      return FUNCTIONS[p](...args)
    }
    if (p === 'pi') return Math.PI
    if (!Object.hasOwn(names, p)) throw Error('name')
    return names[p]
  }
  const factor = () => { let v = atom(); while (parts[at] === '%') { at++; v /= 100 } return v }
  const power = () => { const v = factor(); if (parts[at] !== '^') return v; at++; return v ** power() }
  const product = () => {
    let v = power(), more = false
    while (parts[at] === '*' || parts[at] === '/') { const op = parts[at++], w = power(); v = op === '*' ? v * w : v / w; more = true }
    alone = !more
    return v
  }
  const sum = () => {
    let v = product()
    // "200 + 10%" is ten percent of the 200. "20% + 5%" is a plain sum.
    const rate = parts[at - 1] === '%'
    while (parts[at] === '+' || parts[at] === '-') { const op = parts[at++], w = product(), part = !rate && alone && parts[at - 1] === '%' ? v * w : w; v = op === '+' ? v + part : v - part }
    return v
  }
  const v = sum()
  if (at !== parts.length) throw Error('rest')
  if (v?.date !== undefined ? !Number.isFinite(v.date) : !Number.isFinite(v)) throw Error('no number')
  return v
}
const show = (v) => (v?.date !== undefined ? new Date(v.date).toISOString().slice(0, 10) : v && Math.abs(v) < 0.001 ? String(Number(v.toPrecision(6))) : String(Number(Number(v.toPrecision(14)).toFixed(6))))

const GRAMMAR = String.raw`root ::= "none" | line ("\n" line){0,7}
line ::= name " = " sum
name ::= [a-z] [a-z_]{1,24}
sum ::= product (" "? [+-] " "? product){0,12}
product ::= power (" "? [*/] " "? power){0,12}
power ::= unit ("^" unit)?
unit ::= "-"? (number | date | call | "pi" | name | "(" sum ")")
number ::= [0-9]{1,15} ("." [0-9]{1,8})?
date ::= [0-9] [0-9] [0-9] [0-9] "-" [0-9] [0-9] "-" [0-9] [0-9]
call ::= ("sqrt" | "ln" | "log10" | "exp" | "round" | "floor" | "ceil" | "min" | "max" | "days" | "add_days" | "npv" | "irr") "(" sum (", " sum){0,40} ")"`
const RULES = `You turn questions into calculations. Do not calculate anything yourself. Use one line for each step, in the form: name = expression. Later lines may use earlier names. The last lines are the results that were asked for.
Allowed: numbers, + - * / ^ ( ), pi, sqrt, ln, log10, exp, round, floor, ceil, min, max, days(2026-03-05, 2026-04-01) for the days between two dates, add_days(2026-03-05, 10) for a later date, npv(rate, first, second, third) and irr(first, second, third) for the net present value and the internal rate of return of amounts one period apart, the first one today. Write 0 as the first one when nothing is paid today. Write a percentage as number/100. Use the numbers of the question unchanged. Constants that everybody knows, such as 60 minutes in an hour, may be added.
Every question whose answer is an amount, a time, a date, a share or a change that follows from its numbers gets a calculation. Only when nothing has to be calculated, such as for facts, names and texts, write: none

Question: 4 friends share a bill of 86.40 and add a 15% tip. What does each pay?
with_tip = 86.40 * (1 + 15/100)
each_pays = with_tip / 4

Question: Which is newer, version 3.2 or 3.4?
none

Question: a town with 8200 people shrinks by 2% every year. size in 6 years?
size = 8200 * (1 - 2/100)^6

Question: put 40, 65.5 and 12 together please
together = 40 + 65.5 + 12

Question: 2 hours 45 minutes of video at 6 MB per second, how many GB
seconds = 2 * 3600 + 45 * 60
size_gb = seconds * 6 / 1000

Question: npv at 8% and irr of -1000, 600 and 700?
net_present_value = npv(8/100, -1000, 600, 700)
irr_percent = irr(-1000, 600, 700) * 100

Question: Who won the finals of 1998 and 2002?
none`
const COMMON = new Set([0, 0.5, 1, 1.5, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 16, 24, 30, 31, 52, 60, 100, 180, 360, 365, 365.25, 366, 1000, 1024, 3600, 10000, 1000000, 86400, 1440, 168, 1.8, 32, 273.15, 3.6, 3.14159, 3.1416, 2.54, 1.609, 1.60934, 1.609344, 0.453592, 2.20462, 25.4, 0.3048, 28.35, 3.785, 3.78541])
const DIGITS = /\d(?:[\d,]*\d)?(?:\.\d+)?/g
const WORDS = /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|dozen|half|quarter|third|double|twice|triple)\b/gi
const ASKS = /\b(?:how (?:much|many|long|old|far|big|large|fast|high)|what|whats|when|which|calculate|compute|work out|figure out|total|sum|add|subtract|multipl\w+|divide|split|share|convert|percent\w*|average|mean|profit|loss|margin|interest|payment|enough|difference|left|remaining|afford|cost|area|volume|circumference|bmi|rate|speed|ratio|value|per (?:day|week|month|year|hour|person|unit)|in (?:kg|km|miles|pounds|meters|feet|inches|liters|litres|gallons|celsius|fahrenheit|minutes|hours|seconds))\b|[%?=]/i
// With a single number only these ask for a calculation.
const ONE = /\b(?:convert|square root|area|volume|circumference|radius|diameter|per (?:day|week|month|hour|year)|(?:in|to|into|as) (?:kg|kilos?|km|kilomet\w+|miles?|pounds?|lbs?|met(?:er|re)s?|feet|inch\w*|cm|lit(?:er|re)s?|gallons?|celsius|fahrenheit|minutes|hours|seconds|days|weeks|grams?|ounces?|gb|mb))\b/i
// Formulas with letters, complex numbers and proofs are no chain of plain steps. The model thinks them through by itself.
const SYMBOLS = /\\(?:frac|sqrt|neq?|cdot|sum|int|pi|left|begin|mathbb|leq?|geq?|times)\b|\$\s*(?:\\|\(?[a-z](?![a-z]{2}))[^$\n]*\$|(?<![\p{L}\p{N}])[a-z]\s*\^\s*[\d{(n]|\b(?:let|where|suppose(?: that)?|given that|for all)\s+\$?[a-z]\$?\s+(?:be|is|are|=)|\bcomplex numbers?\b|\b(?:polynomials?|matri(?:x|ces)|eigen\w+|modulo|integers? (?:n|k|m)|prove|derivative|integral)\b/iu
function needed(ask) {
  const line = ask.trim()
  if (!line || line.length > 1500 || line.includes('```') || /[a-z]:[\\/]|https?:/i.test(line) || SYMBOLS.test(line)) return false
  const amount = (line.match(DIGITS) || []).length + (line.match(WORDS) || []).length
  return (amount >= 2 && ASKS.test(line)) || (amount === 1 && ONE.test(line))
}
// ---- An equation with the unknown x ----
// Up to the second degree the app solves it by itself. A small model wrote the formula down with a wrong sign, and the app called the result calculated.
const SOLVE = /\b(?:solve|solutions?|roots?(?! (?:causes?|of (?:the|this|all|every) (?:problem|issue|error|fault|evil)|folder|dir\w*|user|access|password|node|element))|zeros?|find x|value of x|what is x|x equal)\b|(?<!\p{L})(?:löse|lösung(?:en)?|nullstellen?)(?!\p{L})/iu
const SIDE = String.raw`[\dx.()^*/+\-²·×−–\t ]`, UNKNOWN = new RegExp(`(?<![\\w.])(${SIDE}*[\\dx)²]\\s*)=(?!=)(${SIDE}+)`, 'i')
// The equation has to stand between words. "2,5x = 5", "sin x = 0.5", "y + x = 5", "20% of x = 10", "x³ - 4x = 0" and "3x = 6 + y" would be cut
// in the middle, a dash with a space behind it can be the sign of a list, and "1.200" is a thousand in German.
const FRONT = /(?:^|[\n;!?•]|,\s|[^\d\s]\s*[:.]|(?<![\p{L}\p{N}])(?:["'“„]|solve|equations?|if|when|where|given|that|this|these|please|find|for|in|x|(?:solutions?|roots|zeros?) (?:of|to|for|in)|löse|gleichung(?:en)?|wenn|bitte|(?:lösung(?:en)?|nullstellen?) (?:von|der|für)))\s*$/iu
const BACK = /^\s*(?:$|[;!?)"'”“\n]|[.:,](?!\d)|(?<=\s)(?!mod\b)\p{L}{2,}|(?<=\s)\((?!\s*mod\b))/iu
const TORN = /^\s*[-–−+*/]\s|\d\s*[x×]\s+\(/i, THOUSAND = /(?<!\p{L})(?:löse|gleichung|lösung|nullstelle)[^]*\d\.\d{3}(?!\d)/iu
const divisor = (a, b) => (b ? divisor(b, a % b) : Math.abs(a))
// "more": a further equation of the same request, so the word was said already.
function roots(ask, more) {
  const m = String(ask).length < 1500 && (more || SOLVE.test(ask)) && UNKNOWN.exec(ask)
  if (!m || !/x/i.test(m[1] + m[2])) return
  if (TORN.test(m[1]) || THOUSAND.test(ask) || !FRONT.test(ask.slice(0, m.index)) || !BACK.test(ask.slice(m.index + m[1].length + 1 + m[2].search(/[^\dx)²]*$/i)))) return
  // "Solve for x 2x + 3 = 11": the first x stands alone.
  const tidy = (s) => s.toLowerCase().replace(/[−–]/g, '-').replace(/[·×]/g, '*').replace(/²/g, '^2').trim().replace(/^x\s+(?=[\dx(])/, '').replace(/[^\dx)]+$/, '')
  const left = tidy(m[1]), right = tidy(m[2]), source = m[0].trim().replace(/[^\dx)²]+$/i, ''), ready = (s) => s.replace(/(\d|x|\))\s*(?=[x(])/g, '$1*')
  const f = (x) => evaluate(ready(left), { x }) - evaluate(ready(right), { x })
  // "Retries x 3 = 9" and "3x4 = 12 blocks" cannot be read as one.
  try { f(1.37) } catch { return }
  try {
    const whole = (v) => (Math.abs(v - Math.round(v)) < 1e-9 ? Math.round(v) : v)
    const c = whole(f(0)), a = whole((f(1) + f(-1)) / 2 - c), b = whole((f(1) - f(-1)) / 2)
    if ((!a && !b) || [2, -2, 3, 7.5].some((x) => Math.abs(f(x) - (a * x * x + b * x + c)) > 1e-7 * (1 + Math.abs(f(x))))) return { source }
    const E = b * b - 4 * a * c, D = Math.abs(E) < 1e-12 * (b * b + Math.abs(4 * a * c)) ? 0 : E, root = Math.sqrt(D), over = (p, q) => {
      if (![p, q].every(Number.isInteger) || p % q === 0) return show(p / q)
      const g = divisor(p, q) * Math.sign(q)
      return `${p / g}/${q / g} (${show(p / q)})`
    }
    const all = !a ? [over(-c, b)] : D < 0 ? [] : [...new Set([over(-b + root, 2 * a), over(-b - root, 2 * a)])]
    return { source, text: `${left} = ${right} ` + (all.length ? `is true for x = ${all.join(' and x = ')}` : 'has no real solution') }
  } catch { return { source } }
}
// The steps that the model wrote down, calculated by the app. Undefined when there is nothing to calculate.
function work(written, ask) {
  // "-1000,600,700" are three amounts and "1,250,000" is one.
  const given = new Set((ask.match(DIGITS) || []).flatMap((s) => (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s) ? [s.replaceAll(',', '')] : s.split(','))).map(Number))
  const names = {}, rows = []
  for (const line of written.trim().split('\n')) {
    const m = line.match(/^([a-z][a-z_]*) = (.+)$/)
    if (!m) return
    // A number that is neither in the question nor a known constant was made up.
    for (const n of m[2].replace(/\d{4}-\d{2}-\d{2}/g, '').match(DIGITS) || [])
      if (!given.has(Number(n)) && !COMMON.has(Number(n)) && ![1000, 1000000].some((k) => given.has(Number(n) / k)) && !(Number(n) <= 20)) return
    try { names[m[1]] = evaluate(m[2], names) } catch { return }
    // A step without any arithmetic is only a copy of the question.
    if (/[+*/^(]|\s-\s/.test(m[2])) rows.push({ name: m[1].replaceAll('_', ' '), how: m[2], value: show(names[m[1]]) })
  }
  return rows.length ? rows : undefined
}
async function plan(engine, ask, context, signal) {
  const reply = await engine.json('/v1/chat/completions', {
    model: 'FinalCommand', stream: false, temperature: 0, max_tokens: 260, cache_prompt: true, grammar: GRAMMAR,
    messages: [{ role: 'system', content: RULES }, { role: 'user', content: `Today is ${require('./clock.cjs').day()}.\n${context ? context + '\n' : ''}Question: ${ask.trim()}` }],
    chat_template_kwargs: { enable_thinking: false }, reasoning_budget_tokens: 0,
  }, AbortSignal.any([signal, AbortSignal.timeout(9000)]))
  const choice = reply?.choices?.[0]
  if (choice?.finish_reason !== 'stop') return { written: choice?.message?.content || '' }
  const written = choice.message.content || ''
  const rows = /^none/.test(written) ? undefined : work(written, ask)
  return { written, rows: rows && (await sound(engine, (context ? context + '\n' : '') + ask.trim(), rows, signal)) ? rows : undefined }
}
// The steps were written down without thinking. Where ages, heads and legs or shares of a rest hang together they are often wrong, and the
// model then trusts them more than its own thinking. Asked once whether the steps are right, it knows: of 40 word problems with such a plan
// all right ones got 0.81 or more and all wrong ones 0.67 or less.
const SOUND = 0.75
async function sound(engine, ask, rows, signal) {
  const reply = await engine.json('/v1/chat/completions', {
    model: 'FinalCommand', stream: false, temperature: 0, max_tokens: 1, logprobs: true, top_logprobs: 8, cache_prompt: true,
    messages: [{ role: 'user', content: `Question: ${ask}\n\nSteps:\n${rows.map((r) => `${r.name} = ${r.how} = ${r.value}`).join('\n')}\n\nIs every step right and is the last line the answer to the question? Reply with yes or no.` }],
    chat_template_kwargs: { enable_thinking: false }, reasoning_budget_tokens: 0,
  }, AbortSignal.any([signal, AbortSignal.timeout(6000)])).catch(() => { signal.throwIfAborted() })
  const words = reply?.choices?.[0]?.logprobs?.content?.[0]?.top_logprobs || []
  return words.reduce((n, w) => n + (/^\W*(?:yes|ja)\W*$/i.test(w.token) ? Math.exp(w.logprob) : 0), 0) >= SOUND
}

// ---- A problem that is thought through ----
// "Let z be a complex number with z^5 = 1. Compute z + 1/z": no plain steps, but one result.
const FINDS = /\b(?:find|compute|calculate|evaluate|simplify|determine|solve|factor|express|how many|how much|what (?:is|are)|which)\b/i
const MAKES = /\b(?:scripts?|code|program\w*|python|javascript|function that|write|create|build|draw|plot|graph|chart|excel|spreadsheet|sheet|file|folder|explain|movie|film|book)\b/i
const puzzle = (ask) => ask.length < 1500 && SYMBOLS.test(ask) && FINDS.test(ask) && !MAKES.test(ask) && !/`|https?:|[a-z]:[\\/]/i.test(ask) && (/\\[a-z]+|\$[^$\n]*\$|[a-z]\s*\^\s*[\d{(n]/i.test(ask) || (ask.match(DIGITS) || []).length > 1)
// With the instructions and some 35 tools in front of it the model thinks shorter and misreads the numbers: of 24 runs of hard word problems
// it got 17 right, and 22 with nothing but the question. So it gets the question alone first, and answers with that result.
const THINKS = [0, 512, 1536, 4096]
async function think(engine, ask, level, signal) {
  const budget = THINKS[level]
  if (!budget) return
  const reply = await engine.json('/v1/chat/completions', {
    model: 'FinalCommand', stream: false, temperature: 0.2, max_tokens: budget + 900, cache_prompt: true,
    messages: [{ role: 'user', content: ask.trim() }], chat_template_kwargs: { enable_thinking: true }, reasoning_budget_tokens: budget,
  }, AbortSignal.any([signal, AbortSignal.timeout(60000)]))
  const choice = reply?.choices?.[0], said = String(choice?.message?.content || '').replace(/<think>[^]*?<\/think>/g, '').trim()
  // Cut off, without a number, or with a sum that is not true: then the model starts from the beginning.
  if (choice?.finish_reason !== 'stop' || !/\d/.test(said) || said.length > 4000 || wrong(said, ask).length) return
  return said
}

// ---- Sums inside a finished answer ----
const plain = (s) => s.replace(/(?<![\w.])0x([\da-f]{1,12})\b/gi, (_, h) => String(parseInt(h, 16)))
  .replace(/\\(?:times|cdot)\b/g, '*').replace(/\\div\b/g, '/').replace(/\\(?:approx|simeq)\b/g, '≈').replace(/\\left|\\right|\\,|\\;|\\!|\\text\{[^}]*\}/g, '')
  .replace(/\\%/g, '%').replace(/(?<=[\d)])\*\*(?=\d)/g, '^').replace(/\*\*|__|`|\$|[€£¥]/g, '').replace(/[×·]|(?<=[\d)]\s*)x(?=\s*[\d(])/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/\^\{([^{}]+)\}/g, '^($1)').replace(/≈|≃|~=/g, '=')
// What follows the result can be its second half: 5 remainder 3, 2 3/4, 11:30, 1.8e19, 1 500, 1 hour 40 minutes.
// A percent sign belongs to the result, also behind a space. Read without it, "7.6% / 12 = 0.6333% (0.006333)" was "recalculated" to 0.0063. A bracket behind it only says the same once more.
// A root sign or a small base in front belongs to the sum: "√16 + 1 = 5" and "log₂8 + 1 = 4" are right, and 16 + 1 is not what they say.
const EQUATION = /(?<!\d:)(?<![\w.,)^*/+\-√∛∜±∓₀-₉]\s*)((?:\(\s*)*-?\d[\d,]*(?:\.\d+)?%?(?:(?:\s*[)(+\-*/^])+\s*\d[\d,]*(?:\.\d+)?%?|\s*\))+)\s*=\s*(-?\d[\d,]*(?:\.\d+)?)(\s*%|)(?!\s*[%‰*/^+]|(?<!%)\s*\(|[\d,.]*\d|\s*-\s*\d|:\d|\s+\d+\/\d|\s*[¼-¾⅐-⅞]|e[+]?\d|p\b|[\s'’]\d{3}(?!\d)|\s*(?:h|hours?|hrs?|days?|weeks?|months?|years?|min(?:ute)?s?|ft|feet|lbs?|pounds?)\s*(?:and\s*)?\d)/gi
// "1.2 million", "3 km", "2.25 hours": the word behind the number carries a power of the unit.
const SCALES = [24, 60, 100, 1000, 1024, 3600, 1e6, 1024 ** 2, 1e9, 1e12]
const short = (x, n) => Number(x.toFixed(n)) || show(x)
// Every written sum whose result cannot be right, even when its decimal inputs were rounded before.
function wrong(answer, asked = '') {
  const found = []
  // Numbers of the question were not rounded by anyone. A percentage also appears as 0.05 or 1.05.
  const given = new Set((asked.match(DIGITS) || []).map((s) => Number(s.replaceAll(',', ''))).flatMap((n) => [n, n / 100, 1 + n / 100, 1 - n / 100]).map((n) => n.toPrecision(10)))
  for (const line of plain(answer.replace(/```[\s\S]*?```/g, '')).split('\n')) {
    if (/\b(?:not|wrong|incorrect|instead of|binary|octal|hexadecimal|mod(?:ulo)?)\b/i.test(line)) continue
    for (const { 0: whole, 1: left, 2: right, 3: percent, index } of line.matchAll(EQUATION)) {
      if (!/[+*/^]|\d\s*-\s*\d/.test(left) || /^\d{4}\s*-\s*\d|^\d+\/\d+\/\d+$|^\d+-\d+$/.test(left.trim())) continue
      const said = Number(right.replaceAll(',', ''))
      // In a decoding step ^ is XOR and no power.
      if (/^\d+(?:\s*\^\s*\d+)+$/.test(left.trim()) && said === left.split('^').reduce((a, b) => a ^ b, 0)) continue
      // European notation cannot be told apart here, so it is left alone.
      if (/\d,\d{1,2}(?!\d)|\d,\d{4,}/.test(left + ' ' + right)) continue
      // "85 + 20% + 5%" takes the second share of the 85 or of the 102.
      if (/\d\s*[+-]\s*[\d.]+%.*[+-]\s*[\d.]+%/.test(left)) continue
      try {
        const value = (s) => evaluate(s)
        const exact = value(left), next = line.slice(index + whole.length)
        const near = (x, y) => Math.abs(x / y - 1) < 0.05
        if (said && /^\s*\p{L}/u.test(next) && SCALES.some((k) => near(exact, said * k) || near(exact * k, said))) continue
        if (/^\s*\d+\s*\/\s*\d+\s*$/.test(left) && said === Math.floor(exact) && /\b(?:remainder|rem|rest|left ?over|integer|whole|full)\b|^\s*r\.?\s?\d/i.test(next)) continue
        // "1.200 + 300 = 1.500" is right where the dot parts the thousands.
        const thousands = (s) => s.replace(/(?<=\d)[.,](?=\d{3}(?!\d))/g, '')
        if (/\d\.\d{3}(?!\d)/.test(left + ' ' + right) && Math.abs(value(thousands(left)) - thousands(right)) < 0.51) continue
        let slack = 0
        for (const m of left.matchAll(/\d[\d,]*\.(\d+)/g)) {
          if (given.has(Number(m[0].replaceAll(',', '')).toPrecision(10))) continue
          const half = 0.5 * 10 ** -m[1].length
          const moved = left.slice(0, m.index) + '(' + m[0] + '+' + half.toFixed(m[1].length + 1) + ')' + left.slice(m.index + m[0].length)
          slack += Math.abs(value(moved) - exact)
        }
        const unit = 0.5 * 10 ** -(right.split('.')[1]?.length || 0) * 1.02
        const close = (x) => Math.abs(x - said) <= slack + unit
        // "0.25 = 25%" and "3/4 = 75%" are the same number. Whole numbers may be rounded to hundreds or thousands.
        const zeros = !right.includes('.') && right.match(/0+$/)?.[0].length
        if (close(exact) || (percent && close(exact * 100)) || (zeros && Math.abs(exact - said) <= slack + 0.5 * 10 ** zeros)) continue
        found.push({ left: left.trim().replace(/\s+/g, ' ').replaceAll('*', '×'), said: right.replace(/,$/, '') + percent, value: short(percent && !/\*\s*100\b|\b100\s*\*/.test(left) && Math.abs(exact) * 3 < Math.abs(said) ? exact * 100 : exact, Math.max(2, right.split('.')[1]?.length || 0)) + percent })
      } catch {}
    }
  }
  return found
}
// "Approved payouts: €22,000.00" above a table with 12,500.50 and 9,500.00: the amounts of the answer's own table and the total beside them.
const MONEY = /^[*_\s]*[-+]?(?:[$€£¥₹]|EUR|USD|GBP)?\s?-?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s?(?:[$€£¥₹]|EUR|USD|GBP)?[*_\s]*$/i, amount = (s) => { const m = MONEY.exec(s); return m ? Number(m[1].replaceAll(',', '') + (m[2] || '')) * (/^[^\d]*-/.test(s) ? -1 : 1) : NaN }
const commas = (s) => s.replace(/\B(?<!\.\d*)(?=(\d{3})+(?!\d))/g, ',')
const ALL = /(?<!\p{L})(?:totals?|sum|altogether|in all|overall|combined|payouts?)(?!\p{L})/iu, PART = /(?<!\p{L})(?:top|largest|biggest|highest|first|last|examples?|sample|some|e\.g\.|including|selected|average|mean|median|rounded|about|roughly|approx\w*|excluding|without|before|after|per|remaining|budget|target)(?!\p{L})/iu
function apart(answer) {
  const text = plain(answer.replace(/```[\s\S]*?```/g, '')), out = [], tables = [...answer.replace(/```[\s\S]*?```/g, '').matchAll(/(?:^[ \t]*\|.*\|[ \t]*(?:\n|$)){4,}/gm)]
  // With several tables nobody can say which of them a total is about.
  if (tables.length !== 1) return out
  const rows = tables[0][0].trim().split('\n').map((l) => l.trim().slice(1, -1).split('|').map((c) => c.trim())), head = rows[0], body = rows.slice(2).filter((r) => r.length === head.length)
  if (!/^[\s|:-]+$/.test(rows[1].join('|')) || body.length !== rows.length - 2 || body.some((r) => /^\W*(?:\.\.\.|…)\W*$/.test(r[0]))) return out
  const foot = ALL.test(body.at(-1)[0]) ? body.at(-1) : null, list = foot ? body.slice(0, -1) : body
  if (list.length < 2 || list.some((r) => ALL.test(r[0]))) return out
  const outside = text.split('\n').filter((l) => !l.trim().startsWith('|') && ALL.test(l) && !PART.test(l)).flatMap((l) => [...l.matchAll(/(?<![\w.,/-])[$€£¥₹]?\s?\d{1,3}(?:,\d{3})*\.\d{2}(?![\d%]|,\d|\s?%)|(?<![\w.,/-])[$€£¥₹]?\s?\d{4,}\.\d{2}(?![\d%]|\s?%)/g)].map((m) => m[0].trim()))
  for (let c = 1; c < head.length; c++) {
    const nums = list.map((r) => amount(r[c])), small = list.every((r) => /\.\d{2}\D*$/.test(r[c]))
    if (nums.some(Number.isNaN) || /%|percent|share|rate|average|balance|running|cumulative|year|date/i.test(head[c]) || !small) continue
    const sum = Math.round(nums.reduce((a, b) => a + b, 0) * 100) / 100, slack = 0.005 * list.length + 0.001
    // Only a slip: a total that is far away counts something else.
    const off = (s) => { const n = amount(s); return !Number.isNaN(n) && Math.abs(n - sum) > slack && Math.abs(n - sum) <= Math.abs(sum) * 0.02 }
    const said = foot && /\.\d{2}\D*$/.test(foot[c]) && off(foot[c]) ? foot[c] : !outside.some((s) => Math.abs(amount(s) - sum) <= slack) && outside.find(off)
    if (said) out.push({ is: `The amounts under "${head[c].replace(/[*_`]/g, '')}" in the table add up to ${commas(sum.toFixed(2))}`, said: said.replace(/[*_`]/g, '').trim() })
  }
  return out.slice(0, 2)
}
// The sums that the app itself gave the model with a table, see asked-sum.cjs and table-sums.cjs. How many rows there were is none of them.
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
const added = (messages) => new Set(messages.flatMap((m) => [...text(m).matchAll(/\bAdded up by the app[^\n:]*:([^\n]*)/g)]).flatMap(([, l]) => l.replace(/\d+ rows?\b/g, '').match(DIGITS) || []).map(amount))
function correct(answer, asked, messages = []) {
  const sums = wrong(answer, asked).slice(0, 4).map((x) => ({ is: `${x.left} = ${commas(x.value)}`, said: x.said })), all = sums.length ? sums : apart(String(answer || '')), own = added(messages)
  // "40 + 30 = 117", and 117 is what the app added up. So the sum is right, and a row was left out in front of it.
  const right = all.filter((x) => own.has(amount(x.said))), list = all.filter((x) => !right.includes(x))
  return (list.length ? `\n\n> **Recalculated:** ${list.map((x) => `${x.is}, not ${x.said}`).join('. ')}.${sums.length ? ` Results that build on ${list.length > 1 ? 'these numbers' : 'this number'} change too.` : ''}` : '') +
    (right.length ? `\n\n> **Added up by the app:** ${right.map((x) => `${x.said} is right. ${x.is}, so the answer does not show the right amounts for it`).join('. ')}.` : '')
}
module.exports = { needed, puzzle, think, plan, work, roots, evaluate, wrong, correct, apart, show }
