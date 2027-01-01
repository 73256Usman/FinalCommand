'use strict'
// The times in a question ("from January to June", "December 1 to 10", "the last two months"), and which rows of a small table lie in them, see asked-sum.cjs.
// A day is a number here: 20261202 is 2 December 2026, and 1202 a 2 December without its year. 20261200 is all of that month, 20260000 all of that year.
const { MONTH_NAME, month, day, yearless } = require('./list-values.cjs')
const LONG = 'January February March April May June July August September October November December'.split(' ')
const ONES = 'first second third fourth fifth sixth seventh eighth ninth'.split(' ')
const NTH = [...ONES, ...'tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth'.split(' '), ...ONES.map((w) => 'twenty (?:- )?' + w), 'thirtieth', 'thirty (?:- )?first']
const any = (list, flags = 'iu') => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list})(?![\\p{L}\\p{N}])`, flags)
// "Twenty-first" has to go before "first".
const COUNTS = [NTH, 'one two three four five six seven eight nine ten eleven twelve'.split(' ')].flatMap((l) => l.map((w, i) => [any(w, 'giu'), 'D' + (i + 1)]).reverse()), MONTHS = any(MONTH_NAME, 'giu')
const y = (n) => Math.floor(n / 1e4), m = (n) => Math.floor(n / 100) % 100, d = (n) => n % 100, short = (n) => n % 1e4
const list = (l) => [l.slice(0, -1).join(', '), l.at(-1)].filter(Boolean).join(' and ')

// The day of every row, or of every column where the months stand beside each other. Nothing for a table without a time, and for one with two dates in a row.
function clock({ numbers, when, key }) {
  const heads = numbers.map((h) => [h, day(h, false) || yearless(h)]).filter(([, n]) => n), days = when.length === 1 && key.get(when[0])?.days
  if (heads.length && !when.length) return { days: heads.map(([, n]) => n), heads: heads.map(([h]) => h) }
  return days ? { days } : null
}
// The text of a question (small letters, a space around every sign) with its times as signs: P1201 is the first of December, R1000:1200 October to December, and R1100: since November.
// A number that is no time stays there as D60, and then nobody understands the question.
function times(text, days, now) {
  const dated = days.every(y), P = (dd, mm, yy) => 'P' + ((yy || 0) * 1e4 + mm * 100 + +dd), R = (a, b) => (b ? `R${a}:${b}` : '~'), re = (s) => new RegExp(s, 'g')
  const back = (months, by = 0) => { const t = new Date(now.getFullYear(), now.getMonth() - months, by ? now.getDate() + 1 - by : 1); return P(by && t.getDate(), t.getMonth() + 1, dated && t.getFullYear()) }
  let s = text.replace(/\b((?:19|20)\d\d) - (\d\d?) - (\d\d?)\b/g, (_, yy, mm, dd) => P(dd, mm, yy))
  // The numbers as D, the months as M and the years as Y. "2000 euros" and "2000 steps" are no years.
  for (const [w, n] of COUNTS) s = s.replace(w, n)
  s = s.replace(/\bq([1-4])\b/g, 'D$1 quarter').replace(/\b(\d{1,2})(?:st|nd|rd|th)?\b/g, 'D$1').replace(MONTHS, (w) => (w === 'may' ? w : 'M' + month(w)))
    .replace(/(?<=(?:\b(?:in|of|from|to|until|till|through|since|between|and|for|during|year|quarter)|[DM]\d+|[,&-]) )((?:19|20)\d\d)\b/g, 'Y$1').replace(/([DMY]\d+) [-–—] /g, '$1 to ')
    // "Over the last two months" are those two, and "over my budget" is none of it.
    .replace(/\bover (?=(?:(?:all|the|this|these|last|past|whole|entire|full) )*(?:[DM]\d|(?:months?|days|year)\b))/g, '')
    .replace(/\bthis (?:(?:whole|entire|full) )?year\b/g, dated ? 'Y' + now.getFullYear() : 'the year').replace(/(?<!\bthe )\blast year\b/g, (x) => (dated ? 'Y' + (now.getFullYear() - 1) : x))
  // "The fourth quarter", "the first half of 2026", and "the last two months of the year".
  const all = m(days[0]) ? [...new Set(days.map((n) => Math.floor(n / 100)))] : [], year = '(?: of)? (?:the year|Y(\\d+))', part = (a, b, c) => R(+(c || 0) * 1e4 + a * 100, +(c || 0) * 1e4 + b * 100), some = 'D(\\d|1[0-2]) months'
  s = s.replace(re(`\\bD([1-4]) quarter(?:${year})?`), (_, n, c) => part(n * 3 - 2, n * 3, c)).replace(re(`\\bD([12]) half${year}`), (_, n, c) => part(n * 6 - 5, n * 6, c)).replace(re(`\\bD1 ${some}${year}`), (_, n, c) => part(1, n, c)).replace(re(`\\blast ${some}${year}`), (_, n, c) => part(13 - n, 12, c))
  const yy = '(?:(?: ,)?(?: of)? Y(\\d+))?', dd = 'D(0?[1-9]|[12]\\d|3[01])\\b'
  s = s.replace(re(`\\b${dd} (?:of )?M(\\d+)${yy}`), (_, a, b, c) => P(a, b, c)).replace(re(`\\bM(\\d+) (?:the )?${dd}${yy}`), (_, b, a, c) => P(a, b, c)).replace(re(`\\bM(\\d+)${yy}`), (_, b, c) => P(0, b, c))
  // "Last November" is over: in December that of this year, while "last December" is a year ago.
  s = s.replace(/\b(?:last|this past) P(\d\d?)00\b/g, (_, n) => (n <= now.getMonth() ? P(0, n) : dated ? P(0, n, now.getFullYear() - 1) : '~'))
  s = s.replace(/\bthis month\b/g, back(0)).replace(/(?<!\bthe )\blast month\b/g, back(1)).replace(/\btoday\b/g, back(0, 1)).replace(/\byesterday\b/g, back(0, 2))
  // "December 1 to 10" and "the 1st to the 10th of December": one of the two has the month.
  const link = '(?:to|until|till|through|and|,)(?: and)? (?:the )?'
  for (let was; was !== s;) {
    was = s
    s = s.replace(re(`\\bP(\\d+) (${link})${dd}`), (x, p, w, n) => (d(p) ? `P${p} ${w}P${p - d(p) + +n}` : x)).replace(re(`\\b${dd} (${link})P(\\d+)`), (x, n, w, p) => (d(p) ? `P${p - d(p) + +n} ${w}P${p}` : x))
  }
  // "The first two months" are those of the list. "The last two" are told from now, so the list has to go up to this month or the one before.
  const known = (dated && all.sort((a, b) => a - b)) || all.every((n, i) => !i || n > all[i - 1]) ? all : [], ago = (n) => back(n).slice(1) / 100, late = [0, 1].find((n) => ago(n) === all.at(-1))
  s = s.replace(/\bD1 D(\d+) months\b/g, (_, n) => R(known[0] * 100, known[n - 1] * 100)).replace(/\b(?:last|past) D(\d+) months\b/g, (_, n) => R(ago(late + +n - 1) * 100, ago(late) * 100))
  // "These three months" and "the whole year" are everything, if the list holds just that.
  s = s.replace(/\bD(\d+) (months|days)\b/g, (x, n, what) => (+n === (what === 'months' ? all.length : d(days[0]) && new Set(days).size) ? '' : x))
    .replace(/(?<=\b(?:all|the|these) )(?:months|days)\b/g, '').replace(/(?<=\b(?:all|the|whole|entire|full) )year\b/g, (x) => (new Set(days.map(y)).size < 2 ? '' : x))
    .replace(/\bY(\d+)\b/g, (_, c) => P(0, 0, c)).replace(/\b(?:month|year) (?:of )?(?=P\d)/g, '')
  const from = '(?:the )?(?:(?:start|beginning) of )?P(\\d+)', to = '(?:all the way |up )?(?:to|until|till|through)(?: and including)? (?:the )?(?:end of )?P(\\d+)'
  return s.replace(/\bbetween (?:the )?P(\d+) and (?:the )?P(\d+)/g, 'R$1:$2').replace(re(`\\b(?:from )?${from} ${to}`), 'R$1:$2').replace(re(`\\bsince ${from}`), 'R$1:').replace(/\bfrom (?:the )?P(\d+) on(?:wards?)?\b(?! [\p{L}\p{N}])/gu, 'R$1:')
}
// Which of the days lie in a time [from, to]. Without an end it goes on. null: it cannot be told, as a day in a list that only has months, or a January that is there in two years.
// undefined: the question names a year, and the list has none. Where other columns say what a row is about ("mixed"), the months may come again and again.
function within([a, b], days, mixed) {
  const dated = days.every(y), last = (n) => n + (d(n) ? 0 : m(n) ? 99 : 9999), pick = (lo, hi) => days.map((n) => n >= lo && n <= hi)
  if (!dated && (days.some(y) || y(a) || y(b))) return
  if ([d, m].some((f) => (f(a) || f(b)) && !days.every(f))) return null
  if (!dated) {
    const runs = days.map(m).filter((n, i, l) => n !== l[i - 1]), up = runs.every((n, i) => !i || n > runs[i - 1]), hit = b === null ? pick(a, Infinity) : a <= b ? pick(a, last(b)) : days.map((n) => n >= a || n <= last(b)), at = [...new Set(days.filter((_, i) => hit[i]).map((n) => runs.indexOf(m(n))))]
    if (new Set(runs).size < runs.length) return mixed && a <= b ? hit : null
    // "October to March" is no stretch of a list that runs from January to December, and "since November" none of one that goes on in January.
    return at.every((n, i) => !i || n === at[i - 1] + 1) && (b === null ? up : a <= b || !up) ? hit : null
  }
  // "Since November" and "in November" without the year: the one that the list has, if it has only one.
  if (b === null) { const from = y(a) ? [a] : [...new Set(days.filter((n) => m(n) === m(a)).map(y))].map((n) => n * 1e4 + a); return from.length === 1 ? pick(from[0], Infinity) : null }
  const next = short(b) < short(a) ? 1 : 0, first = Math.min(...days.map(y)), years = y(a) ? [y(a)] : y(b) ? [y(b) - next] : [first - 1, ...new Set(days.map(y))]
  const hits = years.map((n) => pick(n * 1e4 + short(a), last((y(b) || n + next) * 1e4 + short(b)))).filter((l) => l.some(Boolean))
  return hits.length > 1 ? null : hits[0] || days.map(() => false)
}
// "in October and December", "from January to June", "on December 3".
function spell(spans) {
  const title = (n) => [LONG[m(n) - 1], d(n), y(n)].filter(Boolean).join(' '), at = (l) => `${l.every(([a]) => d(a)) ? 'on' : 'in'} ${list(l.map(([a]) => title(a)))}`
  return spans.every(([a, b]) => a === b) ? at(spans) : list(spans.map(([a, b]) => (b === null ? `since ${title(a)}` : a === b ? at([[a]]) : `from ${title(a)} to ${title(b)}`)))
}
module.exports = { any, list, clock, times, within, spell }
