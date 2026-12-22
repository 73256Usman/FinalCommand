'use strict'
// Calculations in words. The model only writes down how to calculate, in a form that leaves no room for
// anything else. The app does the arithmetic. Sums inside a finished answer are recalculated as well.
const DAY = 86400000
const FUNCTIONS = {
  sqrt: Math.sqrt, ln: Math.log, log10: Math.log10, exp: Math.exp, abs: Math.abs, floor: Math.floor, ceil: Math.ceil,
  round: (x, d = 0) => Math.round((x + Number.EPSILON) * 10 ** d) / 10 ** d, min: Math.min, max: Math.max,
}
const date = (s) => {
  const t = Date.parse(s + 'T00:00:00Z')
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== s) throw Error('date')
  return t
}
// Evaluates one expression with names from earlier lines. "wide" also returns how far rounded inputs can move the result.
function evaluate(source, names = {}) {
  const parts = source.match(/\d{4}-\d{2}-\d{2}|\d[\d,]*(?:\.\d+)?|\.\d+|[a-z_][a-z_0-9]*|[()+\-*/^,%]/gi) || []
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
    let v = power()
    while (parts[at] === '*' || parts[at] === '/') { const op = parts[at++], w = power(); v = op === '*' ? v * w : v / w }
    return v
  }
  const sum = () => {
    let v = product()
    while (parts[at] === '+' || parts[at] === '-') { const op = parts[at++], w = product(); v = op === '+' ? v + w : v - w }
    return v
  }
  const v = sum()
  if (at !== parts.length) throw Error('rest')
  if (v?.date !== undefined ? !Number.isFinite(v.date) : !Number.isFinite(v)) throw Error('no number')
  return v
}
const show = (v) => (v?.date !== undefined ? new Date(v.date).toISOString().slice(0, 10) : String(Number(Number(v.toPrecision(14)).toFixed(6))))

const GRAMMAR = String.raw`root ::= "none" | line ("\n" line){0,7}
line ::= name " = " sum
name ::= [a-z] [a-z_]{1,24}
sum ::= product (" "? [+-] " "? product){0,12}
product ::= power (" "? [*/] " "? power){0,12}
power ::= unit ("^" unit)?
unit ::= "-"? (number | date | call | "pi" | name | "(" sum ")")
number ::= [0-9]{1,15} ("." [0-9]{1,8})?
date ::= [0-9] [0-9] [0-9] [0-9] "-" [0-9] [0-9] "-" [0-9] [0-9]
call ::= ("sqrt" | "ln" | "log10" | "exp" | "round" | "floor" | "ceil" | "min" | "max" | "days" | "add_days") "(" sum (", " sum){0,8} ")"`
const RULES = `You turn questions into calculations. Do not calculate anything yourself. Use one line for each step, in the form: name = expression. Later lines may use earlier names. The last lines are the results that were asked for.
Allowed: numbers, + - * / ^ ( ), pi, sqrt, ln, log10, exp, round, floor, ceil, min, max, days(2026-03-05, 2026-04-01) for the days between two dates, add_days(2026-03-05, 10) for a later date. Write a percentage as number/100. Use the numbers of the question unchanged. Constants that everybody knows, such as 60 minutes in an hour, may be added.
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

Question: Who won the finals of 1998 and 2002?
none`
const COMMON = new Set([0, 0.5, 1, 1.5, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 16, 24, 30, 31, 52, 60, 100, 180, 360, 365, 365.25, 366, 1000, 1024, 3600, 10000, 1000000, 86400, 1440, 168, 1.8, 32, 273.15, 3.6, 3.14159, 3.1416, 2.54, 1.609, 1.60934, 1.609344, 0.453592, 2.20462, 25.4, 0.3048, 28.35, 3.785, 3.78541])
const DIGITS = /\d[\d,]*(?:\.\d+)?/g
const WORDS = /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|dozen|half|quarter|third|double|twice|triple)\b/gi
const ASKS = /\b(?:how (?:much|many|long|old|far|big|large|fast|high)|what|whats|when|which|calculate|compute|work out|figure out|total|sum|add|subtract|multipl\w+|divide|split|share|convert|percent\w*|average|mean|profit|loss|margin|interest|payment|enough|difference|left|remaining|afford|cost|area|volume|circumference|bmi|rate|speed|ratio|value|per (?:day|week|month|year|hour|person|unit)|in (?:kg|km|miles|pounds|meters|feet|inches|liters|litres|gallons|celsius|fahrenheit|minutes|hours|seconds))\b|[%?=]/i
// With a single number only these ask for a calculation.
const ONE = /\b(?:convert|square root|area|volume|circumference|radius|diameter|per (?:day|week|month|hour|year)|(?:in|to|into|as) (?:kg|kilos?|km|kilomet\w+|miles?|pounds?|lbs?|met(?:er|re)s?|feet|inch\w*|cm|lit(?:er|re)s?|gallons?|celsius|fahrenheit|minutes|hours|seconds|days|weeks|grams?|ounces?|gb|mb))\b/i
function needed(ask) {
  const line = ask.trim()
  if (!line || line.length > 1500 || line.includes('```') || /[a-z]:[\\/]|https?:/i.test(line)) return false
  const amount = (line.match(DIGITS) || []).length + (line.match(WORDS) || []).length
  return (amount >= 2 && ASKS.test(line)) || (amount === 1 && ONE.test(line))
}
// The steps that the model wrote down, calculated by the app. Undefined when there is nothing to calculate.
function work(written, ask) {
  const given = new Set((ask.match(DIGITS) || []).map((s) => Number(s.replaceAll(',', ''))))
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
    messages: [{ role: 'system', content: RULES }, { role: 'user', content: `Today is ${new Date().toISOString().slice(0, 10)}.\n${context ? context + '\n' : ''}Question: ${ask.trim()}` }],
    chat_template_kwargs: { enable_thinking: false }, reasoning_budget_tokens: 0,
  }, AbortSignal.any([signal, AbortSignal.timeout(9000)]))
  const choice = reply?.choices?.[0]
  if (choice?.finish_reason !== 'stop') return { written: choice?.message?.content || '' }
  const written = choice.message.content || ''
  return { written, rows: /^none/.test(written) ? undefined : work(written, ask) }
}

// ---- Sums inside a finished answer ----
const plain = (s) => s
  .replace(/\\(?:times|cdot)\b/g, '*').replace(/\\div\b/g, '/').replace(/\\(?:approx|simeq)\b/g, '≈').replace(/\\left|\\right|\\,|\\;|\\!|\\text\{[^}]*\}/g, '')
  .replace(/\\%/g, '%').replace(/\*\*|__|`|\$|[€£¥]/g, '').replace(/[×·]|(?<=[\d)]\s*)x(?=\s*[\d(])/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/\^\{([^{}]+)\}/g, '^($1)').replace(/≈|≃|~=/g, '=')
const EQUATION = /(?<![\w.,)^*/+-]\s*)((?:\(\s*)*-?\d[\d,]*(?:\.\d+)?%?(?:(?:\s*[)(+\-*/^])+\s*\d[\d,]*(?:\.\d+)?%?|\s*\))+)\s*=\s*(-?\d[\d,]*(?:\.\d+)?)(%?)(?!\s*[*/^+(]|[\d,.]*\d|\s*-\s*\d)/g
// Every written sum whose result cannot be right, even when its decimal inputs were rounded before.
function wrong(answer, asked = '') {
  const found = []
  // Numbers of the question were not rounded by anyone. A percentage also appears as 0.05 or 1.05.
  const given = new Set((asked.match(DIGITS) || []).map((s) => Number(s.replaceAll(',', ''))).flatMap((n) => [n, n / 100, 1 + n / 100, 1 - n / 100]).map((n) => n.toPrecision(10)))
  for (const line of plain(answer.replace(/```[\s\S]*?```/g, '')).split('\n')) {
    if (/\b(?:not|wrong|incorrect|instead of)\b/i.test(line)) continue
    for (const [, left, right, percent] of line.matchAll(EQUATION)) {
      if (!/[+*/^]|\d\s*-\s*\d/.test(left) || /^\d{4}\s*-\s*\d|^\d+\/\d+\/\d+$/.test(left.trim())) continue
      const said = Number(right.replaceAll(',', ''))
      // European notation cannot be told apart here, so it is left alone.
      if (/\d,\d{1,2}(?!\d)|\d,\d{4,}/.test(left + ' ' + right)) continue
      try {
        const value = (s) => evaluate(s)
        const exact = value(left)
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
        found.push({ left: left.trim().replace(/\s+/g, ' ').replaceAll('*', '×'), said: right + percent, value: Number((percent && !left.includes('%') ? exact * 100 : exact).toFixed(Math.max(2, right.split('.')[1]?.length || 0))) + percent })
      } catch {}
    }
  }
  return found
}
function correct(answer, asked) {
  const list = wrong(answer, asked).slice(0, 4)
  return list.length ? '\n\n> **Recalculated:** ' + list.map((x) => `${x.left} = ${x.value.replace(/\B(?<!\.\d*)(?=(\d{3})+(?!\d))/g, ',')}, not ${x.said}`).join('. ') + '. Results that build on ' + (list.length > 1 ? 'these numbers' : 'this number') + ' change too.' : ''
}
module.exports = { needed, plan, work, evaluate, wrong, correct, show }
