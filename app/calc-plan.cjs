'use strict'
// "Build a runway calculator with sliders, cards, a chart and a table": in nearly every page that the model wrote for that, a slider moved nothing, every row
// showed the last month, or a number was left out. fc_calc.py makes the page and checks the formulas, and the model only gives the numbers and the formulas.
const fs = require('node:fs'), path = require('node:path')
const THING = /\b(?:calculators?|simulators?|estimators?|(?:projection|forecast|planning|what[- ]?if) (?:tool|page|dashboard|app))\b/i
const MAKE = /\b(?:build|make|create|generate|design|write|code|develop|set up|put together|need|want|give me|get me)\b/i
// What moves with sliders or has a table month by month. A plain pocket calculator with keys, or one for dates and units, is another page.
const PARTS = /\b(?:sliders?|kpis?|kpi cards?|projections?|what[- ]?if|interactive (?:chart|graph))\b/i
const TOPIC = /\b(?:mortgage|loan|runway|savings?|retirement|pension|roi|return on investment|break[- ]?even|compound|interest|investment|debt|credit card|payoff|tip|budget|pricing|profit|margin|revenue|saas|mrr|burn|cash ?flow|rent(?:al)?|cap rate|lease|car|solar|fuel|commission|discount|salary|payroll|cost|freelance|hourly rate|subscription|churn|ltv|cac|unit economics)\b/i
const ELSEWHERE = /\b(?:excel|xlsx|spr[ea]+d[ -]?sh?[ea]+ts?|google sheets?|csv|word|docx?|pdf|power ?point|slides|python|powershell|bash|script|command line|cli|terminal|react|vue|svelte|angular|next\.?js|typescript|flutter|android|ios|swift|kotlin|java|c#|c\+\+|rust|electron|tkinter|api|scientific|keypad|date|age|bmi|unit|currency|landing ?page|web ?site|home ?page|startup|blog|article|logo|slogan|tax return) ?\b/i
const CHANGE = /^\W*(?:(?:please|can you|could you|now|then|and|also|ok|hey|hi)\W+)*(?:fix|change|update|add|remove|improve|edit|explain|open|check|review|test|debug|repair|why|how|what|where|is|are|does|do|did)\b/i
// "gross_margin_pct" as a person reads it.
const label = (k) => { const s = String(k).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/\s+(?:pct|percent|percentage)$/i, ' (%)').replace(/\s+usd$/i, '').trim(); return (s[0] || '').toUpperCase() + s.slice(1).replace(/\b(?:mrr|arr|roi|ltv|cac|apr|apy|vat)\b/gi, (w) => w.toUpperCase()) }
function title(ask, folder) {
  const said = /(?<![\w.-])([\w-]+)\.html?\b/i.exec(ask)?.[1]
  if (said) return said + '.html'
  const at = /((?:[a-z]+[ -]){0,3})(calculator|simulator|estimator)/i.exec(ask), words = (at?.[1] || '').split(/[ -]/).filter((w) => w && !/^(?:an?|the|my|our|me|us|new|clean|nice|good|simple|basic|cool|modern|light|dark|theme|themed|interactive|beautiful|pretty|build|make|create|html|web|page|with|for|of|one|online|small|little)$/i.test(w))
  const name = [...words, at?.[2] || 'calculator'].join('_').toLowerCase()
  for (let n = 1; ; n++) { const f = `${name}${n > 1 ? '_' + n : ''}.html`; if (n > 50 || !fs.existsSync(path.join(folder || '.', f))) return f }
}
// The first step for such a page: { act, tool, script, note } or null.
function first(ask, folder) {
  const said = String(ask || '')
  if (said.length > 900 || !THING.test(said) || !MAKE.test(said) || CHANGE.test(said) || ELSEWHERE.test(said.replace(/\b(?:no|without) [\w-]+/gi, ' ')) || !(PARTS.test(said) || TOPIC.test(said))) return null
  // A page of this name is somebody's work, and a change of it is another job.
  const named = /(?<![\w.-])([\w-]+\.html?)\b/i.exec(said)?.[1]
  if (named && fs.existsSync(path.join(folder || '.', named))) return null
  const found = require('./page-asked.cjs').given(said, folder || '.', '', true), known = found.length <= 12 && new Set(found.map((x) => label(x.name).toLowerCase())).size === found.length ? found : [], goes = /\b(?:month(?:s|ly)?|years?|yearly|annual|weeks?|projections?|table|chart|graph|over time|forecast|runway|cash ?flow|schedule|amorti[sz]ation|compound|retirement|payoff|growth)\b/i.test(said)
  const long = /\b(\d{1,3})[ -]?(month|year|week|quarter|day)s?\b/i.exec(said), step = long ? long[2][0].toUpperCase() + long[2].slice(1).toLowerCase() : /\b(?:mortgage|loan|retirement|pension|compound|amorti[sz]ation|savings?|investment|yearly|annual|years)\b/i.test(said) && !/\bmonth/i.test(said) ? 'Year' : 'Month'
  // How long a loan runs is a number of its own, and the table follows it.
  const loan = /\b(?:mortgage|loan|amorti[sz]ation|financing|car payment)\b/i.test(said), term = !known.length && !long && (loan || step === 'Year')
  const coin = /€|\beuros?\b/i.test(said) ? '€' : /£|\bpounds?\b/i.test(said) ? '£' : /₹|\brupees?\b/i.test(said) ? '₹' : ''
  const put = [`title="…"`, `inputs={${known.length ? known.map((x) => `"${label(x.name)}": ${x.n}`).join(', ') : '"…": 0, "…": 0' + (term ? ', "Years": ' + (loan ? 30 : 10) : '')}}`, goes && `steps=${long ? +long[1] : term ? '"Years"' : 12}, step="${term ? 'Year' : step}", start={"…": "…"}, each={"…": "…", "…": "…"}`, 'results={"…": "…", "…": "…", "…": "…"}', goes && 'chart=["…"]', /\bdark\b/i.test(said) && !/\bnot? dark\b/i.test(said) && 'theme="dark"', coin && `currency="${coin}"`].filter(Boolean).join(', ')
  return { act: true, tool: 'run_python', script: true, known: known.length, note: `The person wants a calculator page. One call in run_python makes the whole page: a slider and a box for each number, cards, ${goes ? 'a chart and a table, ' : ''}all connected and tested. You only give the numbers and the formulas in place of each "…". The call is: from fc_calc import calculator; calculator("${title(said, folder)}", ${put})
inputs are the numbers that a person can change${known.length ? `. They stand in the call already, taken from ${known[0].file}, so do not read that file first and leave none out` : ', with sensible first values where the person gave none, such as "Interest rate (%)": 6.5'}. A formula uses their names in small letters with _ (${known.length ? known.slice(0, 3).map((x) => label(x.name).toLowerCase().replace(/%/g, ' pct ').replace(/\W+/g, '_').replace(/^_|_$/g, '')).join(', ') : 'interest_rate_pct'}), and a percent is divided by 100 in it.
${goes ? `each holds the columns of the table: what happens in one ${(term ? 'Year' : step).toLowerCase()}, from top to bottom. The name of a column in its own formula is its value so far, and start says what it begins with. Example for savings: start={"Balance": "deposit"}, each={"Interest": "Balance * interest_rate_pct / 100 / 12", "Balance": "Balance + Interest + monthly_saving"}, for one month. What comes in is added, what goes out is taken off.${loan ? ' For a loan, payment(loan_amount, interest_rate_pct, years) is what is paid each month, and owed(loan_amount, interest_rate_pct, years, year * 12) is what is still owed after that year.' : ''}
results are the cards, about four that this person cares about: a column stands for its last value there, and total(Interest), highest(Balance), first(Balance < 0) for the first ${(term ? 'Year' : step).toLowerCase()} in which that is so.` : 'results are the cards. Example: results={"Tip": "bill * tip_pct / 100", "Each person pays": "bill * (1 + tip_pct / 100) / people"}.'}
Do not write the page by hand. The call prints the results: check that they make sense, then open the page if the person asked for that, and name the main result in one or two sentences.` }
}
module.exports = { first, label }
