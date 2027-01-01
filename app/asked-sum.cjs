'use strict'
// The part of a small table that a question asks for ("food from January to June", "groceries in November", "everything without the fuel"), added up by the app.
// Seen on a real PC while only the sums of whole columns and months stood behind the table: 4 of 4 answers about the food from January to June told that
// of the whole year. A small model takes the sum that is offered, also one that does not fit. So every word of the question has to be understood here.
const { MONTH_NAME } = require('./list-values.cjs')
const { SUMMARY } = require('./sheet-sums.cjs').words
const { sorted, sums, NAME, COUNTED, PERIOD } = require('./table-sums.cjs')
const { any, list, clock, times, within, spell } = require('./asked-time.cjs')
// "On food, actually on the gym" takes back what was said before. "Food and, um, the gym" does not.
const WAIT = 'actually|well|oh|um|uh|hmm', WAITS = new RegExp(`^(?:${WAIT})$`)
// Words that only ask, and words for what such a table holds. One of the second kind may also stand in a name of the table ("power bill"), and then it is open what is meant.
const ASKS = new Set(('how much what did do does i we you me my our your us the a an of on for at in to with during throughout within is was were are be been have has had ve s d it that this these there spend spent spending pay paid cost costs go went gone going use used add added up ' +
  'sum sums total totals altogether overall combined together all everything whole entire complete full grand amount amounts money please sir madam tell show give say find out see check look read open calculate can could would will know want need like let ' +
  'hey hi hello ok okay so then now just only already again also exactly exact really about roughly approximately think guess believe remember maybe probably quickly thanks thank number figure answer any anything buy bought into ' +
  'am paying btw wonder wondering curious idea remind telling trying question').split(' ').concat(WAIT.split('|')))
// "On going out", "for the show", "with Will" and "food to go" are things and people, and there such a word asks nothing.
const THING = / (?:on|for|at|with) (?:(?:the|a|my|our) )?(go|show|check|will)(?= )|(?<! (?:is|are|was|were|money)) (going)(?= out )| to (go)(?= out )|(?<= N\d+) to (go)| (?:the|a) (show|check)/
// What people say around a question. It changes nothing about the part that is asked for, and most of these words alone could: "pay back", "quick lunch", "more", "if".
const ASIDE = any("by the way|in general|for (?:example|instance)|(?<=, )more or less|give or take|(?:real|really|super|very) quick|(?:(?:another|D1|quick|short|more|last|little) )+question|if (?:you (?:know|can|could|don ' t mind)|i may(?: ask)?)|(?:would|do) you mind|happen to know|(?:pull|bring) up|help me|i ' m|we ' re|i mean(?= [.?!])|i (?:forgot|(?:don ' t|can ' t|cannot|do not|can not) (?:remember|recall|know))(?= (?:[,.] )?(?:how|what))|very much|(?<=[NPR]\\d\\S* )alone|(?<!(?:pay|paid|paying|give|my|the) )back(?= in P\\d)|(?:a few|a|D\\d) (?:single |short )?(?:sentence|word)s?|(?:keep|make) it (?:short|brief)", 'giu')
const NOUNS = 'expense expenditure purchase payment thing stuff item category group kind type file table list sheet spreadsheet csv record row dollar euro buck pound period'.split(' ')
// "At the store", "my bills" and "on shopping" are some of them, and nobody here knows which. Beside a name of the table they say nothing more.
const VAGUE = /^(?:shop|store|shopping|bills?|payment|purchase|item)$/
// A summary of one month wants its sum, and one of the whole table all of them.
const SUMS_UP = /^(?:summar\w+|overview|recap|breakdown|break|down|write|report|short|brief)$/
// What makes a part smaller than the sums of whole months and names.
const LIMITS = any('before|after|since|until|till|between|through|first|last|next|past|early|late|mid|half|quarter|begin\\w*|start\\w*|end|(?<!\\ba )years?|months|weeks?|weekends?|weekdays?|days?|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|summer|winter|spring|autumn|fall|holidays?|christmas|easter|if|no|not|never|\\w+n[\'’]t|exclud\\w*|minus|aside|leav\\w*|\\d+\\w*|from .+ to')
// Such a question wants to compare or to take one from the other, and for that the sums of all months and names are right.
const COMPARES = any('more|less|most|least|fewer|than|(?:high|low|bigg|small|larg|cheap)est|expensive|cheaper|which|when|average|per|each|every|monthly|weekly|daily|compar\\w*|differen\\w*|versus|vs|or|percent\\w*|%|share|fraction|portion|ratio|left(?! out)|remain\\w*|sav(?:e|ed|ings)|earn\\w*|balance|profit|los[est]')
const TOTAL = any('totals?|altogether|all|overall|combined|together|sums?|add(?:s|ed)? up|whole|entire|everything'), DID = /\b(?:spen[dt]|spending|paid|paying)\b|\b(?:did|do|does|have|has)\b.*\b(?:pay|cost)\b|\bcost (?:me|us)\b|\bhow (?:much|many|long|far)\b[^?]*\b(?:did|have|has|went|'ve)\b/i
const OUT = any("(?:if (?:i|you|we) )?(?:(?:leave|leaving) out|(?:not|without|do not|don ' t) (?:count|counting|include|including))|except|with the exception of|exclud(?:e|ing)|without|(?<!N\\d+ )minus|besides|other than|on top of|in addition to|(?:apart|aside) from|ignoring|(?<=(?:everything|all|anything) )but", 'giu')
// The shape of a question, one letter for each word: N a name of the table, T a time, U a word that nobody knows, S "in total", p "on", t "the", q "how", v "it", and "w" for any other.
const SHAPES = [['N', /^N\d/], ['T', /^[PR]\d/], ['S', /^(?:total|altogether|overall|everything)$/], ['p', /^(?:on|for|at|from|in)$/], ['t', /^(?:the|my|our)$/], ['q', /^(?:how|what|why)$/], ['v', /^(?:it|that|this|them|me|an?)$/], [',', /^,$/], ['&', /^&$/]]
// "Gas and groceries", "groceries in November, and how much on gas" and "in total and on groceries" ask for more than the names that are known. "Vegan groceries", "groceries online and
// fuel" and "clothes and twice the fuel" ask for less. "My wife and I", "groceries, and why so much?" and "groceries, and send it to Anna" name no second thing.
const MORE = /(?:^|,)[^N]*U[^N]*(?:,t*|&[pt]*)N|q[^N]*U[^N]*&q[^N]*N|N[^U]*&(?:q[^N]*p)?[pt]*U+(?![UNtv])|^[^N]*S[^N]*&(?:q.*|[pt]*)N|N[^U]*&(?:q[^Nv]*)?[pt]*S(?![UN])/
// "Coffee in November and groceries in December" are two times, and "groceries in November and in total" may be.
const APART = /T.*[NU].*T|N[^&]*T.*&.*S/
const words = (s) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []
// "grocery" and "groceries", "tax" and "taxes", "shoe" and "shoes" are the same word.
const forms = (w) => (w.length > 3 ? [w.replace(/s$/, ''), w.replace(/es$/, ''), w.replace(/ies$/, 'y')] : [w]), same = (a, b) => forms(a).some((x) => forms(b).includes(x))

// The question without the file that it names: "according to my expenses" is expenses_2026.csv as well. "In December" is a time, also where the file is called october_december.csv.
function plainly(question, file) {
  const own = words(file.replace(/\.\w+$/, '')).map((w) => `(?:${forms(w).join('|')})s?`), it = `(?:${[...own, '(?:csv )?(?:file|table|list|sheet|spreadsheet|document|record)s?'].join('|')})`, ends = '(?: dot |\\.)csv'
  return question.replace(/’/g, "'").replace(/\b(?:shell|fork)(?:ed)? out\b/g, 'spend').replace(/\bend(?:ed)? up (?=(?:spend|pay)ing\b)/g, '').replace(any(`(?:according to|based on|going by|judging by|as per|looking at) (?:(?:my|our|the|this|that|these|those) )?${it}(?:[\\s_-]+${it}|${ends})*|${own.join('[\\W_]+')}${ends}`, 'giu'), ' ')
}
// The names of the table and the times in the question as signs, every other word as it is: " how much did i spend on N0 R100:600 ". "~" is a name that leaves open what is meant.
function signs(question, t, time, now) {
  const { rows, names, numbers, cols, gap, when, at, said, kind } = t, picked = []
  const labels = [
    ...(cols.length < 2 && !gap ? [] : numbers.filter((h) => !time?.heads?.includes(h) && !SUMMARY.test(said(h))).map((h) => ({ col: '', of: h, w: words(said(h)) }))),
    ...names.filter((h) => !when.includes(h)).flatMap((h) => [...new Set(rows.filter((r) => kind(r) !== 2).map((r) => at(r, h)))].map((v) => ({ col: h, of: v, w: words(v) }))),
  ].filter((l) => l.w.some((w) => /\p{L}/u.test(w)))
  // A name stands in the app's own line, so a cell that holds a sentence is none. And "April" may be the month, also where somebody has that name.
  const vague = (l) => l.w.every((w) => ASKS.has(w)) || !NAME(l.of) || (time && any(MONTH_NAME).test(l.of))
  const sign = (hits) => (new Set(hits.map((l) => l.col)).size > 1 || hits.some(vague) ? '~' : 'N' + (picked.push({ col: hits[0].col, of: new Set(hits.map((l) => l.of)) }) - 1))
  const tokens = question.match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) || [], text = []
  for (let i = 0; i < tokens.length; i++) {
    // The name that fits the most words. "H&M" and "e-mail" are names as well.
    const reach = (l) => { let k = i; for (const w of l.w) { while (k > i && /^[^\p{L}\p{N},.?!]$/u.test(tokens[k])) k++; if (!tokens[k] || !same(tokens[k].toLowerCase(), w)) return 0; k++ } return k - i }
    const fits = labels.map((l) => [reach(l), l]), most = Math.max(0, ...fits.map(([n]) => n))
    // "How much may I spend" is no month.
    const may = /^may$/i.test(tokens[i]) && (/^(?:in|of|from|to|since|until|till|through|between|and|for|during)$/i.test(tokens[i - 1]) || (tokens[i] === 'May' && !/^(?:i|we)$/i.test(tokens[i + 1])))
    text.push(most ? sign(fits.filter(([n]) => n === most).map(([, l]) => l)) : may ? 'M5' : tokens[i].toLowerCase()); i += Math.max(0, most - 1)
  }
  return { text: times(` ${text.join(' ')} `.replace(OUT, 'X'), time?.days || [], now), picked, labels, sign }
}
// What is asked for and what is left out, each a list of { col, of }: '' stands for the heads over the numbers, "time" for a stretch of time. And the words that nobody here understands.
// "More": more is asked for than the names that are known. Then these make no part, and "named" are the columns that they stand in.
function understood(question, t, time, file, now, more = false) {
  const { text, picked, labels, sign } = signs(question, t, time, now), odd = (w) => LIMITS.test(w) || COMPARES.test(w)
  // The name of the file and of the columns say nothing about a part. But "before" and "2026" do, also where a file is called so.
  const title = words(file), plain = [...[...NOUNS, ...title, ...t.names.filter((h) => !PERIOD.test(h)).flatMap((h) => words(t.said(h)))].filter((w) => !odd(w)), ...(t.cols.length < 2 && !t.gap ? words(t.said(t.cols[0])) : [])]
  const s = text.replace(/^ (?:hey|hi|hello|ok|okay) (?:, )?\p{Ll}+ (?=[,.!] )/u, ' ').replace(/^ (?:(?:alright|all right|right|yeah|yes|yep|sure|cool|great|perfect|nice|good|awesome) [,.!] )+/, ' ').replace(ASIDE, '').replace(any('so far|until now|to date|(?:come|comes|came|adds|amounted) (?:out |up )?to|work out|(?<=how )(?:high|big|large)', 'giu'), '')
    .replace(/\bnumber of\b/g, 'many').replace(/\bmany (?=(?:euro|dollar|buck|pound)s\b)/g, '').replace(any('as well as|along with|together with|plus|and', 'giu'), '&').replace(new RegExp(`& (?:, )?(?:${WAIT}) `, 'g'), '& ').replace(/[+/]/g, '&').replace(/\bboth (?=(?:the )?[NP]\d)/g, '').replace(/(\bN\d+) columns?\b|\b(?:columns?|from|by) (?=N\d)/g, '$1')
  // "By November" and "outside November" are another time than November. And "How much do I have?" does not ask what was spent.
  const named = new Set(), part = [], left = [], open = /\b(?:to|from|by|as|around|outside|following|beyond) (?:(?:of|the) )?[PR]\d|\b(?:do|did) (?:i|we) have (?!to\b)/.test(s) ? ['~'] : THING.exec(s)?.slice(1).filter(Boolean) || []
  let out = false, link = '', last = null, ended = false, many = false, before = '', vague = '', at = false, mixed = false, taken = false, shape = ''
  for (const w of s.split(' ').filter(Boolean)) {
    if (WAITS.test(w)) { taken = true; continue }
    const known = open.length
    const hits = ASKS.has(w) || odd(w) ? [] : labels.filter((l) => l.w.some((x) => same(x, w))), noun = plain.some((x) => same(x, w)), is = hits.length && !noun && !VAGUE.test(w) ? sign(hits) : w
    if (more && /^N\d/.test(is)) { named.add(picked[is.slice(1)].col); continue }
    if (/^[NPR]\d/.test(is)) {
      // "Groceries and fuel" are both of them, and "groceries in November" is less than the groceries.
      const one = is[0] === 'N' ? picked[is.slice(1)] : { col: 'time', of: new Set([is.slice(1).split(':').map((n) => (n ? +n : null))].map(([a, b]) => [a, b === undefined ? a : b])) }, group = out && !left.length ? left : part
      // "Without the fuel at Shell" may leave out all of the fuel, or only what it cost there. "Not counting the rent, food was how much?" leaves out only the rent.
      if (ended || (mixed && is[0] === 'N') || (taken && last?.col === one.col) || (left.includes(last) && (one.col === last.col ? at || link === ',' : one.col !== 'time'))) open.push('~')
      if (last?.col === one.col) { if (link) for (const v of one.of) last.of.add(v); else for (const v of [...last.of]) if (!one.of.has(v)) last.of.delete(v) }
      else if (link === '&' || group.some((g) => g.col === one.col)) open.push('~')
      else group.push((last = one))
      if (!last?.of.size) open.push('~')
      link = ''; taken = false
    } else if (w === 'X') { if (out) open.push('~'); out = true; last = null }
    else if (w === '&' || w === ',') {
      // "Shopping and fuel" is more than the fuel, and so is "gas and groceries" where nothing is called gas.
      if (VAGUE.test(before) || open.includes(before) || (w === '&' && plain.some((x) => same(x, before)))) mixed = true
      link = last && w; taken &&= w === ','
    } else if (/^[.?!;]$/.test(w)) ended = part.length + left.length > 0
    else if (w === 'many' || w === 'time') many = true
    else if (many && /^(?:walk|r[ua]n|burn|dr[io]ve|sle[ep][pt]|work|ride|make|made)(?:ed|t|n)?$/.test(w)) continue
    else if (VAGUE.test(w) && !title.some((x) => same(x, w))) vague = w
    // "How much does a trip cost?" is no sum of all trips.
    else if (/[\p{L}\p{N}~%]/u.test(w) && !ASKS.has(w) && (!noun || hits.length || /^an?$/.test(before))) open.push(w)
    // "Without the rent, how much did I spend on food?": a word that asks ends the list of what is left out.
    if (/^(?:on|for|at|in)$/.test(w)) at = left.includes(last)
    else if (ASKS.has(w) && !/^(?:the|my|our|your)$/.test(w)) { mixed = false; if (left.includes(last)) last = null }
    // "Food expenses" are the food.
    if (!(noun && /^[NPR]\d/.test(before))) before = is
    shape += SHAPES.find(([, like]) => like.test(is))?.[0] || (open.length > known ? 'U' : 'w')
  }
  if (MORE.test(shape)) { if (!APART.test(shape)) return understood(question, t, time, file, now, true); open.push('~') }
  if (vague && part.every((g) => g.col === 'time')) open.push(vague)
  // "And what did I buy?" asks something else, "groceries and things" wants more than the groceries.
  if ((link === '&' && !more && !/ & (?:what|how|tell|show|please)\b[^&]*$/.test(s)) || (out && !left.length)) open.push('~')
  return { part, left, open, out, many, labels, timed: /\b[PR]\d/.test(s), named }
}
// The line for the part that this question asks for. '' if it asks for a part that is not understood: then the sums of the whole table only mislead. Nothing for every other question.
function asked(question, t, file = '', { now = new Date(), talk = false } = {}) {
  // A long text is no such question.
  if (question.length > 500) return
  const { rows, names, usable, cols, gap, beside, alike, all, key, when, said, split, add, kind, at } = t, about = plainly(question, file), time = clock(t), { part, left, open: odd, out, many, labels, timed, named } = understood(about, t, time, file, now), more = named.size > 0, of = (l, col) => l.find((g) => g.col === col)?.of
  const open = of(part, 'time') ? odd.filter((w) => !SUMS_UP.test(w)) : odd, sum = out || TOTAL.test(about) || DID.test(about), none = out ? '' : !sum || COMPARES.test(about) ? undefined : timed || gap || LIMITS.test(about) ? '' : undefined
  // Where one of the names is "me", "my costs" may be only those.
  if (rows.some((r) => names.some((h) => /^(?:me|myself|we|us|i)$/i.test(at(r, h))))) return none
  const some = (k) => rows.filter((r) => kind(r) === k), cells = (l) => l.filter((g) => names.includes(g.col))
  // A word that nobody knows may be another word for a name of the table ("gas" for "fuel"). Then the sums of the time that is asked for are shown name by name.
  const guess = (more || open.length > 0) && none === '' && of(part, 'time') && !out && !some(1).length && open.every((w) => /^\p{Ll}+$/u.test(w) && !LIMITS.test(w))
  if (!guess && (more || open.length || !(sum || of(part, 'time')))) return none
  // "And in December?", "How much was it in November?": of what stands in the question before.
  if (talk && part.length < 2 && /^\W*(?:and|also)\b|\b(?:it|that|this|these|there)\b(?! (?:i|we|month|year|file|table|list)\b)/i.test(about)) return none
  // The rows or the columns of a time. A table that has times which nobody can read is no table without them.
  const during = (l) => { const on = [...(of(l, 'time') || [])].map((p) => (time ? within(p, time.days, names.length > 1) : when.length || names.some((h) => key.get(h)?.torn) ? null : undefined)); return on.includes(undefined) ? undefined : on.includes(null) ? null : on.length && time.days.map((_, i) => on.some((x) => x[i])) }
  const then = during(part), never = during(left)
  if ([then, never].includes(undefined)) return
  if ([then, never].includes(null) || (then && time.heads && of(part, ''))) return none
  const costs = [...some(0), ...some(3)], pool = cells(part).length ? rows.filter((r) => kind(r) !== 2) : costs.length ? costs : some(1), has = (r, g) => g.of.has(at(r, g.col)), here = (i) => (!then || then[i]) && !never[i]
  const L = pool.filter((r) => cells(left).some((g) => has(r, g))), K = pool.filter((r) => cells(part).every((g) => has(r, g)) && !L.includes(r)), R = K.filter((r) => time?.heads || here(rows.indexOf(r)))
  // Where a column holds the total of each row, that one is it.
  const sumup = cols.filter((h) => SUMMARY.test(said(h))), lone = sumup.length ? sumup : cols.length < 2 ? cols : cols.filter((h) => !t.own(h)), chosen = [...(of(part, '') || time?.heads || (alike && !gap ? beside : gap || lone.length > 1 ? [] : lone))], H = chosen.filter((h) => !of(left, '')?.has(h) && (!time?.heads?.includes(h) || here(time.heads.indexOf(h))))
  // What does not add up: two columns that are no costs beside each other, costs and income, or money that may have come in just as well.
  const counted = chosen.every((h) => COUNTED.test(said(h))), kinds = new Set([...R, ...(cells(part).length ? L : [])].map(kind))
  if (!chosen.length || !H.every((h) => (H.length < 2 ? usable : beside).includes(h)) || kinds.size > 1 || kinds.has(3) || (many && !counted)) return none
  // "Without" has to take something away and to leave something. "Food without the gym" is the food, but "the income without the rent" may be what is left of it.
  const off = of(left, '')
  if (off && (chosen.every((h) => off.has(h)) || ![...off, ...chosen].every((h) => alike && beside.includes(h)))) return none
  const given = [of(part, '') && list([...of(part, '')]), ...cells(part).map((g) => list([...g.of]))].filter(Boolean).join(', '), whole = !time?.heads && (counted || (cols.length > 1 && !alike)) ? chosen[0] : !time?.heads && alike && !all ? beside.join(' + ') : some(1).length && costs.length ? 'all costs' : 'everything'
  const span = then && spell([...of(part, 'time')]), gone = left.map((g) => (g.col === 'time' ? spell([...g.of]).replace(/^(?:in|on|from) /, '') : list([...g.of]))), rest = [span, gone.length && 'without ' + list(gone)].filter(Boolean).join(' ')
  // Told on a real PC behind "no row in August": "The data contains only October and November entries", and December was there as well. Or "November was 291", and it was 379. So each
  // month stands there with its sum. What nobody understands has no row there either, and then a sum would be that of something else.
  const from = (n) => n - (n % 100), holds = then && !then.some(Boolean) ? [...new Set(time.days.map(from))] : [], sole = !guess && !time?.heads && new Set(K.map(kind)).size === 1 && kind(K[0]) !== 3
  const held = (n) => { const l = K.filter((r) => from(time.days[rows.indexOf(r)]) === n); return spell([[n, n]]).slice(3) + (sole ? ` (${l.length ? add(l, H) : 0})` : '') }
  if (!R.length || !H.length) return guess && !holds.length ? none : `Looked up by the app for this question: no row ${[given && 'for ' + given, rest].filter(Boolean).join(' ')}.${holds.length && holds.length < 13 ? ` The table holds ${list(holds.map(held))}.` : ''}`
  const by = (h) => [...split(R, h)].map(([k, l]) => [k, add(l, H)]), across = H.map((h) => [h, add(R, [h])]), fits = (l) => l && l.length > 1 && l.length < 13 && l.every(([k]) => NAME(k)), show = (l) => l.map((p) => p.join(' ')).join(', ')
  const months = when.length === 1 && key.get(when[0]) && by(when[0]), others = names.filter((h) => !when.includes(h)).map((h) => [h, by(h)]).filter(([, l]) => fits(l)).sort(([, a], [, b]) => a.length - b.length)
  if (guess) {
    // Only what was bought, where, how and for whom can be a name that is not there: "how much did I waste" wants them all, and so does "in beautiful November". As long as this stood
    // behind the sums, a real PC told all of November for "the supermarket", or asked back which name was meant (16 to 19 of 24 answers right). In front of them it was 24 of 24, and
    // with the total at the end the model adds nothing up itself. "T-shirts" and "AT&T" are one word, as it was said.
    const one = `(?=\\S*(?<![\\p{L}\\p{N}])(?:${open.join('|')})(?![\\p{L}\\p{N}]))[^\\s,.;:?!"“”()[\\]]+`
    const hit = open.length > 0 && ![...labels.flatMap((l) => l.w), ...names.flatMap((h) => words(said(h)))].some((x) => open.some((w) => same(x, w))) && any(`${more ? '' : `(?:on|for|at|from|with|by|in(?! \\p{L}+ ${MONTH_NAME}\\b)|(?<!according )to(?= (?:the|my|our) )|spen(?:[dt]|ding)|pa(?:y|id|ying)|how much|did|do|does) (?:(?:the|my|our|your|an?|some|this|that|these|those|all|just|only|really) )*["“(]?`}(?!(?:by|from|may|must|might|should|shall) )(?<it>${one}(?:,? (?:and )?(?:${one}|out))*)`).exec(about), strange = hit?.groups?.it
    // "At Lidl and in total" needs the sum of Lidl, and a list with more than twelve shops is not shown.
    if ((!fits(across) && !others.length) || [...named].some((col) => (col ? !others.some(([h]) => h === col) : !fits(across)))) return none
    // "Vegan groceries" are fewer than all groceries. Without a word about it, "You spent 157 on vegan groceries" was told.
    // "Nothing is called cash" made "You spent 379 in cash" of all of November (3 of 8 right), and "going out" was taken for the money that goes out (5 of 8). Both were 8 of 8 with "does
    // not say how much of it was". For coffee, the supermarket or train tickets that was no better.
    const evening = /^going out$/i.test(strange), way = /^(?:in|by|with) /i.test(hit?.[0]) ? hit[0].replace(/["“(]/, '') : evening || /\b(?:cash|cards?)$/i.test(strange) ? strange : ''
    const lacks = !strange ? '' : (way ? `the table does not say how much of it was "${way}"` : given ? `the table does not say which of them are "${strange}"` : `nothing in the table is called "${strange}"`) + (evening ? ' (restaurants, cinemas, bars). ' : '. ') + (given ? '' : 'Perhaps one of its names means the same, perhaps none. ')
    return `${lacks && 'Looked up by the app for this question: ' + lacks}Added up by the app, ${lacks && (given || way) ? 'all' : 'only'} ${[given, rest].filter(Boolean).join(' ')}${fits(across) ? ': ' + show(across) : ''}${others.map(([h, l]) => `. By ${h}: ${show(l)}`).join('')}. Everything together: ${add(R, H)}.`
  }
  // What it is made of: the names or the months that were asked for, else the columns, the kinds of things, or the months.
  const pieces = [...cells(part).map((g) => by(g.col)), of(part, '') && across, (then || given) && months, (!time?.heads || then || given) && across, ...others.map(([, l]) => l), months].find(fits) || []
  return `Added up by the app for this question, ${[given || whole, rest].filter(Boolean).join(' ')}: ${add(R, H)}${pieces.length ? ` (${!alike && pieces.length < R.length ? `${R.length} rows: ` : ''}${show(pieces)})` : ''}.`
}
// What stands behind a small table for this question: the part that is asked for, or the sums of everything.
function told(rows, file, question, at) { const t = sorted(rows, file); return t ? asked(question, t, file, at) ?? sums(rows, file, t) : '' }
module.exports = { told, asked }
