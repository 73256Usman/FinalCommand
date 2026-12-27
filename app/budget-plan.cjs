'use strict'
// "Make me a monthly budget spreadsheet" is asked for more than any other workbook. The model wrote its cells one by one, and got one row, zeros
// everywhere, or totals that added up themselves. fc_budget.py makes the workbook, and the model only names the rows that fit the person.
const fs = require('node:fs'), path = require('node:path')
// These need columns or sheets of their own. There the model builds the workbook itself.
const OWN = /\b(?:50\W{0,3}30\W{0,3}20|per ?cent(?:age)?s?|split\w*|(?:room|flat|house) ?mates?|shared|contingenc\w+|net worth|snowball|loans?|mortgages?|forecast\w*|scenarios?|envelopes?|per person|formulas? (?:for|in|that)|(?:(?:two|three|four|five|six|several|separate|different|multiple|more) (?:work)?(?:sheets|tabs|pages)|(?:an?|one|another|the|with|and|also|extra) (?:sheets?|tabs?|pages?) (?:for|named|called|with|like|where|that)|columns? (?:for|named|called|with|like|where)|summary (?:sheet|tab|page)|an? \w+ (?:sheet|tab) and an? \w+ (?:sheet|tab)|separate(?:ly)?|columns?\s*:|macros?|drop ?downs?|pivot\w*|dashboards?))\b|%/i
// An event is paid from one sum. It has no salary.
const EVENT = /\b(?:wedding|marriage|event|party|birthday|trip|travel|vacation|holiday|journey|renovation|remodel\w*|refurbish\w*|project|moving|move|festival|conference|concert|christmas|reunion|funeral|baby|nursery|grocer(?:y|ies)|food|film|campaign|launch)\b/i
const TRACK = /\b(?:expenses?|spending|income|money|costs?|payments?|cash|finances?)(?: and (?:expenses?|spending|income))? ?(?:tracker|tracking|log|journal|diary)\b|\btrack\w* (?:of )?(?:(?:my|our|the|all|daily|every|personal|monthly|weekly|household|family|business) )*(?:expenses?|spending|payments?|purchases|costs?|money)\b/i
const MONTHS = /\b(?:(?:12|twelve|all(?: the)?|each|every|by|per) months?(?! of\b)|month by month|yearly|annual|(?:whole|full|entire|one) year|jan\w* (?:to|through|until|-) dec\w*|months (?:across|as columns|in columns))\b/i
const SMALL = /^(?:an?|the|my|our|me|us|your|new|clean|nice|nicer|good|better|simple|basic|easy|great|cool|real|full|quick|proper|professional|make|create|build|do|write|plan|track|start|set|up|need|want|give|get|have|please|can|you|for|of|in|to|with|and|or|this|that|excel|xlsx|sheet|spreadsheet|spreedsheet|file|template|one|some|blank|empty|big|pretty|beautiful|i|is|it|so|just|help)$/i
// "Salary 4200, rent 1300 and food 450": the amounts are given.
const pairs = (ask) => (String(ask).match(/\p{L}[\p{L} '’&/-]{1,40}?(?:\s*[:=]\s*|\s+(?:is |of |at |for |about |around )?|\s*-\s+)[$€£]?\d[\d,.]*(?:\s*[$€£]|\b)(?!\s*(?:%|months?|people|persons?|years?|weeks?|days?|sheets?|tabs?|rows?|columns?|kids?|adults?))/giu) || []).length
const sign = (ask) => (/€|\beuros?\b|\beur\b/i.test(ask) ? '€' : /£|\bpounds?\b|\bgbp\b/i.test(ask) ? '£' : /₹|\brupees?\b|\binr\b/i.test(ask) ? '₹' : /¥|\byen\b|\bjpy\b/i.test(ask) ? '¥' : '')
// A name that the request gives, or the words before "budget". A file that is there already is somebody's work.
function title(ask, folder, end) {
  const said = /(?<![\w.-])([\w-]+)\.xlsx\b/i.exec(ask)?.[1]
  if (said) return said + '.xlsx'
  const at = new RegExp(`((?:[a-z]+[ -]){0,3})(?:${end})`, 'i').exec(ask)?.[1] || '', words = at.split(/[ -]/).filter((w) => w && !SMALL.test(w))
  const name = [...words, end === 'budget' ? 'budget' : 'expense_tracker'].map((w) => w[0].toUpperCase() + w.slice(1)).join('_')
  for (let n = 1; ; n++) { const f = `${name}${n > 1 ? '_' + n : ''}.xlsx`; if (n > 50 || !fs.existsSync(path.join(folder || '.', f))) return f }
}
// The first step for a budget without any file: { act, tool, script, note } or null.
function first(ask, folder) {
  const said = String(ask || ''), kind = require('./wanted-kind.cjs'), kinds = kind.wanted(said)
  if (said.length > 600 || kinds.length !== 1 || kinds[0].ext[0] !== '.xlsx' || !kind.wallet(said) || OWN.test(said)) return null
  const cap = kind.limit(said), known = pairs(said) >= 3 && !/\b(?:actual\w*|spent|attached|file|csv|folder)\b/i.test(said)
  if (!known && !kind.blank(said)) return null
  const track = !known && !cap && TRACK.test(said), event = !!cap || !track && EVENT.test(known ? said.replace(/\b(?:food|grocer(?:y|ies)|travel|vacation|holidays?|moving|baby)\b/gi, ' ') : said), wish = require('./sheet-charts.cjs').wish(said), coin = sign(said), trade = !track && /\b(?:revenue|sales|turnover|profit)\b/i.test(said)
  const more = [cap && `total=${cap.sum}`, !known && !track && MONTHS.test(said) && 'months=12', trade && 'words=["Revenue", "Costs", "Profit"]', coin && `currency="${coin}"`, wish && `chart=${/^(?:pie|bar|line)\b/.test(wish) ? `"${wish.split(' ')[0]}"` : 'True'}`].filter(Boolean).map((s) => ', ' + s).join('')
  const line = track
    ? `from fc_budget import tracker; tracker("${title(said, folder, 'expenses?|spending|money|costs?|payments?')}", categories=["…", "…"], income=["…"]${more})`
    : `from fc_budget import plan; plan("${title(said, folder, 'budget')}"${event ? '' : known ? ', income={"…": 0}' : ', income=["…", "…"]'}, costs=${known ? '{"…": 0, "…": 0}' : '{"…": ["…", "…"], "…": ["…", "…"]}'}${more})`
  const rows = track ? 'the 8 to 12 categories that this person pays for, and where money comes in' : known ? 'every income and every cost of the request with its amount, under the name that the person uses' : `the ${event ? 'costs' : 'income and the costs'} that belong to this request, about 12 to 20 rows, with those that belong together in one group`
  return { act: true, tool: 'run_python', script: true, note: `The person wants an Excel file. One line in run_python makes the whole workbook, with its layout and currency and with live formulas for every total${track ? ', category and month' : event ? ' and for what is left of the budget' : ' and for what is left'}. You only write the names in place of each "…": ${rows}.${known ? '' : ' Leave out all amounts: nobody knows them yet, and the person fills them in.'} The line is: ${line}\nDo not ask anything first, and do not make a second workbook. Then say in one or two sentences what the file is called and what to fill in.` }
}
module.exports = { first, pairs }
