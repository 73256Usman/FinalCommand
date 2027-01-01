'use strict'
// "Net cash to close: $46,500", and the Word file beside it says $55,500. The amounts of an answer are compared with the ones that this job
// wrote into its workbooks and documents, line by line: only the same words with another number are a contradiction.
const path = require('node:path'), fs = require('node:fs')
const AMOUNT = /(?<![\w.,/:-])([-−–]\s?)?(?:[$€£]|(?:USD|EUR|GBP)\s?)?\s?([-−–]\s?)?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![\d\w]|[.,/:-]\d|\s?%)/u
const PAST = /\b(?:before|previous\w*|earlier|original\w*|old|was|were|used to|instead of|up from|down from|rather than|if|would|could|example|e\.g|about|around|roughly|approximately|almost|nearly|over|under|per|each)\b/i
const clean = (s) => String(s).replace(/[*_`#>|]+/g, ' ').replace(/[’']/g, '').trim()
const label = (s) => clean(s).toLowerCase().replace(/^\W*(?:\d+[.)]\s+)?/, '').replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\b(?:the|your|a|an|is|are|of|now|amount|final|overall|comes? to|shows?)\b/g, ' ').replace(/\s+/g, ' ').trim()
const number = (s) => { const m = AMOUNT.exec(s); return m ? (m[1] || m[2] ? -1 : 1) * +m[3].replace(/,/g, '') : null }
const only = (s) => { const v = clean(s), m = AMOUNT.exec(v); return !!m && !/[\p{L}\d]/u.test(v.replace(m[0], '').replace(/USD|EUR|GBP|\.00/g, '')) }
const good = (l) => l.length > 2 && l.length < 60 && l.split(' ').length < 7 && /\p{L}{3}/u.test(l) && !/^(?:row|page|sheet|slide|step|line|column|section|chapter|version|file|item|month|week|day|year|date|january|february|march|april|may|june|july|august|september|october|november|december)\b/.test(l)
// "Income = 5000, Expenses = -2075, Net Balance = 2925": several of them in one sentence.
function listed(s) {
  const parts = clean(s).replace(/^[^:]{3,80}:\s+(?=\p{L})/u, '').split(/\s*[;•·|]\s*|\s*,\s+(?:and\s+)?|\s+and\s+|\s+\/\s+/), all = []
  for (const p of parts) {
    const m = /^(?:(?:with|a|an|the|your|and)\s+)*([^:=\d$€£]{3,40}?)\s*(?::|=|\bis\b|\bare\b|\bof\b|\bat\b)?\s*([-−–]?\s?(?:[$€£]|(?:USD|EUR|GBP)\s)?\s?[-−–]?\d[\d,]*(?:\.\d{1,2})?(?:\s?(?:€|USD|EUR|GBP))?)[.!)]*$/iu.exec(p.trim())
    if (m && good(label(m[1])) && number(m[2]) !== null) all.push([label(m[1]), number(m[2]), m[1].trim()])
  }
  return all.length > 1 ? all : []
}
// The lines that name one thing and give one number: "Total income: $6,350", "Total income is $6,350", "| Total income | $6,350 |".
function lines(text) {
  const all = []
  for (const raw of String(text).replace(/```[\s\S]*?(?:```|$)/g, ' ').split(/\r?\n/)) {
    if (/\|/.test(raw)) {
      // "$2,720.00 (=SUMIF)": the formula behind the amount says how it is worked out.
      const cells = raw.replace(/^row \d+:/, '').split('|').map((v) => clean(v).replace(/(?<=\d)\s*\(\s*=(?:[^()]|\([^()]*\))*\)$/, '')).filter((v, i, a) => v || (i && i < a.length - 1)), l = label(cells[0] || ''), numbers = cells.slice(1).filter(Boolean)
      if (numbers.length === 1 && only(numbers[0]) && good(l)) { all.push([l, number(numbers[0]), clean(cells[0])]); continue }
      // "| Summary | B3 | Total Expenses | $2,720.00 |": the one amount of the row belongs to the name right in front of it.
      const money = cells.map((v, i) => (i && only(v) && /[$€£]|\b(?:USD|EUR|GBP)\b|\.\d\d$/.test(v) ? i : 0)).filter(Boolean), [k] = money
      if (money.length === 1 && k === cells.length - 1 && k > 1 && kind(label(cells[k - 1])) >= 0 && good(label(cells[k - 1]))) all.push([label(cells[k - 1]), number(cells[k]), clean(cells[k - 1])])
      continue
    }
    const alone = raw.split(/(?<=[.!?])\s+(?=\p{Lu}|\*)/u).filter((s) => { const l = PAST.test(clean(s)) ? [] : listed(s); all.push(...l); return !l.length }).join(' ')
    for (const part of alone.split(/(?<=[.!?;])\s+|(?<=\d),?\s+(?:and|while|but|so|with)\s+|,\s+so\s+(?:that\s+)?/)) {
      const s = clean(part), m = /^(?:[-•]\s*)?([^:=\d]{3,60}?)\s*(?::|=|\s(?:is|are|comes to|now shows|shows)\s)\s*(.+)$/iu.exec(s)
      if (!m || PAST.test(s)) continue
      // "$3630 ($6350 - $2720)": the calculation behind the amount says how it came about.
      const rest = m[2].replace(/[.!]$/, '').replace(/(?<=\d)\s*\([\s\d.,$€£()+*/×÷=−–-]+\)$/, ''), found = AMOUNT.exec(rest), l = label(m[1])
      // "$53,500 - $7,000 = $46,500" is a calculation, and its result stands last.
      if (!found || !good(l) || /^\D*\p{L}{2}/u.test(rest.replace(/\b(?:USD|EUR|GBP)\b/g, '').slice(0, found.index))) continue
      const more = rest.split('=').at(-1), value = /=/.test(rest) ? number(more) : rest.replace(found[0], '').match(/\d/) ? null : number(rest)
      if (value !== null) all.push([l, value, clean(m[1])])
    }
  }
  return all
}
// Income, costs and what is left of them are never the same line.
const KINDS = [/\b(?:net|balance|left|remaining|surplus|deficit|savings?|profit|cash flow)\b/, /\b(?:expens\w*|costs?|spend\w*|spent|outgo\w*|bills)\b/, /\b(?:income|earnings|revenue|sales|inflow)\b/]
const kind = (l) => KINDS.findIndex((k) => k.test(l))
const same = (a, b) => Math.abs(Math.abs(a) - Math.abs(b)) < 0.011 || Math.round(Math.abs(a)) === Math.abs(b) || Math.round(Math.abs(b)) === Math.abs(a)
// What the answer says otherwise than the file: [{ name, said, holds, file }].
function differs(said, files) {
  const told = lines(said), out = []
  if (!told.length) return out
  for (const { file, text } of files) {
    const rows = lines(text), all = [...String(text).matchAll(new RegExp(AMOUNT, 'gu'))].map((m) => +m[3].replace(/,/g, '')), by = new Map()
    for (const [l, n] of rows) by.set(l, [...(by.get(l) || []), n])
    for (const [l, n, name] of told) {
      const own = by.get(l)
      // Two lines of that name in the file, or a number that stands somewhere else in it: then it may be meant.
      if (!own || own.some((v) => !same(v, own[0])) || own.some((v) => same(v, n)) || Math.abs(n) < 10) continue
      // The income of the answer is the net balance of the file: that number does stand there, and it is still the wrong one.
      const at = rows.filter(([, v]) => same(v, n)), swapped = kind(l) >= 0 && at.length > 0 && at.length >= all.filter((v) => same(v, n)).length && at.every(([x]) => kind(x) >= 0 && kind(x) !== kind(l))
      if (!swapped && all.some((v) => same(v, n))) continue
      if (!out.some((o) => o.name === name)) out.push({ name, said: n, holds: own[0], file: path.basename(file), path: file })
    }
  }
  return out
}
// "Cedar Duplex: $31,200 annual net income", and the row of Cedar Duplex has $29,400 in that column.
const bare = (s) => clean(s).toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const FIGURE = /(?<![\w.,/:-])[-−–]?\s?(?:[$€£]\s?)?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?![\d\w]|[.,/:-]\d)\s?%?/gu
function near(shown, v) {
  const n = +shown.replace(/,/g, ''), half = 0.5 * 10 ** -((shown.split('.')[1] || '').length) + 1e-9
  return [v, v * 100].some((x) => Math.abs(Math.abs(x) - n) <= half)
}
function tables(sheets) {
  const out = []
  for (const { rows } of sheets.slice(0, 8)) {
    const list = [...rows].sort((a, b) => a[0] - b[0]), word = (o) => o.v && !o.f && Number.isNaN(Number(o.v))
    const at = list.findIndex(([, r], i) => r.size > 2 && [...r.values()].every(word) && [...(list[i + 1]?.[1].values() || [])].some((o) => o.v && !Number.isNaN(Number(o.v))))
    if (at < 0) continue
    const heads = [...list[at][1]].map(([c, o]) => [c, bare(o.v)]).filter(([, h]) => h), body = list.slice(at + 1).map(([, r]) => [bare([...r.values()].find((o) => word(o))?.v || ''), r]).filter(([n]) => n.length > 3 && /\p{L}{3}/u.test(n))
    // Twelve payments to the same shop have no row that a name could point at.
    out.push({ heads, body: body.filter(([n]) => body.filter(([x]) => x === n).length === 1) })
  }
  return out
}
// "3.7x higher than the median amount of 1,115": that is what the row is compared with, and not its own amount. In "above the rest with an
// amount of 1,115" the figure belongs to the row again.
const AGAINST = /\b(?:median|mean|averages?|avg|typical|usual|normal|baseline|benchmark|threshold|limit|target|than|above|below|versus|vs|against|compared|exceeds?|beats?)\b/
const BESIDE = new RegExp(AGAINST.source + '(?: (?!(?:with|at|it|its)\\b)\\S+)*$')
function crossed(said, sheets, file) {
  const out = [], all = tables(sheets), add = (row, head, shown, o) => {
    const v = Number(o?.v)
    if (!o?.v || Number.isNaN(v) || near(shown, v)) return
    const [name, r] = row
    // The same figure in another column of that row: then only the words beside it are hard to read.
    if ([...r.values()].some((x) => x.v && !Number.isNaN(Number(x.v)) && near(shown, Number(x.v)))) return
    if (!out.some((d) => d.row === name && d.head === head)) out.push({ row: name, head, name: `${name}, ${head}`, said: +shown.replace(/,/g, ''), holds: Math.round(v * 100) / 100, file: path.basename(file), path: file })
  }
  if (!all.length) return out
  let top
  for (const raw of String(said).replace(/```[\s\S]*?(?:```|$)/g, ' ').split(/\r?\n/)) {
    if (/^\s*\|.*\|\s*$/.test(raw)) {
      const cells = raw.trim().slice(1, -1).split('|').map(clean)
      if (cells.every((c) => /^:?-*:?$/.test(c))) continue
      if (!top) { top = cells.map(bare); continue }
      for (const { heads, body } of all) {
        const row = body.find(([n]) => n === bare(cells[0]))
        if (row) cells.forEach((c, i) => { const h = i && heads.find(([, x]) => x === top[i]), m = h && [...c.matchAll(FIGURE)]; if (m?.length === 1) add(row, h[1], m[0][1], row[1].get(h[0])) })
      }
      continue
    }
    top = null
    for (const part of raw.split(/;\s+|(?<=[.!?])\s+(?=\p{Lu}|\*)/u)) {
      const s = clean(part), low = s.toLowerCase()
      if (PAST.test(s.replace(/\([^)]*\)/g, ' '))) continue
      for (const { heads, body } of all) {
        const named = body.filter(([n]) => (' ' + bare(s) + ' ').includes(' ' + n + ' '))
        if (named.length !== 1) continue
        for (const m of s.matchAll(FIGURE)) {
          // The words right behind the figure, up to the next one, or the words right before it.
          const after = bare(low.slice(m.index + m[0].length).split(/[,;.(]|\d|\band\b/)[0]), lead = low.slice(0, m.index).split(/[,;(]|\d\S*|\band\b/).at(-1), front = lead.replace(/\s*(?::|=|\bis\b|\bof\b|\bat\b)\s*$/, ''), before = bare(front)
          const h = heads.filter(([, x]) => x === after || (!after && (before === x || before.endsWith(' ' + x))))
          if (h.length !== 1) continue
          // Only what follows the name of the row: "compared to the Exec amount of 1,115" is about the row itself, and so is "an above average rent".
          const [[name, r]] = named, [[c, head]] = h, o = r.get(c), last = (x) => bare(x.split(':').at(-1)), words = after ? last(lead) : last(front).slice(0, -head.length).trim()
          if (BESIDE.test(words.split(name).at(-1).replace(/\b(?:above|below) average\b/g, ''))) continue
          // "Exec has 48,500, far above the rest, whose amount is 1,115": its own figure stands there too.
          if (AGAINST.test(low) && o?.v && [...s.matchAll(FIGURE)].some((x) => near(x[1], Number(o.v)))) continue
          add(named[0], head, m[1], o)
        }
      }
    }
  }
  return out
}
// "| 2026-07-25 | Salary | 5,400 |", and the file has no day in the row of the salary.
const DAY = /^\d{4}-\d\d-\d\d$/
function days(said, sheets, file) {
  const out = [], day = (o) => (!o?.v ? '' : /^\d{5}(?:\.0+)?$/.test(o.v) ? new Date(Date.UTC(1899, 11, 30) + Math.floor(+o.v) * 864e5).toISOString().slice(0, 10) : String(o.v).slice(0, 10))
  let top = null
  for (const raw of String(said).replace(/```[\s\S]*?(?:```|$)/g, ' ').split(/\r?\n/)) {
    if (!/^\s*\|.*\|\s*$/.test(raw)) { top = null; continue }
    const cells = raw.trim().slice(1, -1).split('|').map(clean)
    if (cells.every((c) => /^:?-*:?$/.test(c))) continue
    if (!top) { top = cells.map(bare); continue }
    const i = cells.findIndex((c) => DAY.test(c))
    if (i < 0 || !top[i] || cells.length !== top.length) continue
    for (const { rows } of sheets.slice(0, 8)) {
      const head = [...rows].find(([, r]) => [...r.values()].some((o) => bare(o.v || '') === top[i])), col = head && [...head[1]].find(([, o]) => bare(o.v || '') === top[i])[0]
      if (!head) continue
      // The row is found by all its other words, and only one row may fit.
      const words = top.map((h, k) => [[...head[1]].find(([, o]) => h && bare(o.v || '') === h)?.[0], bare(cells[k])]).filter(([c, w], k) => k !== i && c && /\p{L}{2}/u.test(w)), fit = words.length ? [...rows].filter(([r, row]) => r > head[0] && words.every(([c, w]) => bare(row.get(c)?.v || '') === w)) : []
      const [r, row] = fit[0] || [], has = day(row?.get(col))
      if (fit.length !== 1 || (has && !DAY.test(has)) || has === cells[i]) continue
      // "Salary" names the row, and "Income" stands in many of them.
      const often = ([c, w]) => [...rows.values()].filter((x) => bare(x.get(c)?.v || '') === w).length + (/\b(?:type|kind|status|class|art)\b/i.test(head[1].get(c)?.v || '') ? 0.5 : /\b(?:category|group)\b/i.test(head[1].get(c)?.v || '') ? 0.25 : 0), name = words.reduce((a, b) => (often(b) < often(a) ? b : a))[1]
      const own = cells[top.findIndex((h, k) => k !== i && /\p{L}{2}/u.test(cells[k]) && bare(cells[k]) === name)]
      out.push({ name: `day of ${own}`, clause: raw.trim(), words: `the row ${r} (${own}) has ${has ? `the day ${has}` : 'no day'}, and not ${cells[i]}`, said: 0, holds: 0, file: path.basename(file), path: file })
      break
    }
  }
  return out
}
// "Cedar Duplex wins annual net income at $29,400": the figure is right, and Pine Duplex has 31,800 in the same column.
const TOP = /\b(?:highest|most|largest|greatest|biggest|top|leads?|leading|leader|wins?|winner|winning|best|strongest)\b/i, LOW = /\b(?:lowest|least|smallest|cheapest|fewest|trails?|weakest|worst)\b/i
const PLAIN = /\b(?:highest|most|largest|greatest|biggest|lowest|least|smallest|cheapest|fewest)\b/i, COSTS = /\b(?:costs?|price|expenses?|fees?|rent|spend\w*|debt|risk|vacancy|churn|loss\w*|time|days|hours|tax\w*|interest|error\w*|rank\w*|no|nr|id)\b/i
const PARTLY = /\b(?:second|third|2nd|3rd|next|runner|another|other than|except|besides|among|of the (?:two|other|remaining)|not|no longer|neither|nor|than|combined|overall|balance|middle|between|both|if|would|could|unless|per)\b|n['’]?t\b|\?\s*$/i
function ranked(said, sheets, file) {
  const out = [], all = tables(sheets).map(({ heads, body }) => ({ heads, body: body.filter(([n]) => !/\b(?:totals?|sum|average|mean|median|avg|min|max|best|winner|highest|lowest|most|least|largest|smallest|biggest|cheapest|fewest|top|worst|leader)\b/.test(n)).filter(([, r]) => r.size > 1 && r.size * 2 >= heads.length) })).filter(({ body }) => body.length > 1)
  if (!all.length) return out
  for (const raw of String(said).replace(/```[\s\S]*?(?:```|$)/g, ' ').split(/\r?\n/)) {
    if (/^\s*\|.*\|\s*$/.test(raw)) continue
    for (const clause of raw.split(/;\s+|(?<=[.!?])\s+(?=\p{Lu}|\*)|,\s+(?:while|whereas|but|and)\s+|\s+(?:while|whereas|but)\s+|,\s+(?:and\s+)?(?=[^,;]{2,60}\s(?:for|as|has|with)\s+(?:the\s+)?(?:best|highest|lowest|most|largest|smallest|cheapest|top)\b)/u)) {
      const s = clean(clause), flat = ` ${bare(clause)} `, top = TOP.test(s), low = LOW.test(s)
      if (top === low || PARTLY.test(s) || PAST.test(s)) continue
      for (const { heads, body } of all) {
        const named = body.filter(([n]) => flat.includes(` ${n} `))
        if (named.length !== 1) continue
        // "Highest net income" also means the column "Annual net income".
        const whole = heads.filter(([, h]) => flat.includes(` ${h} `)), tail = heads.filter(([, h]) => h.split(' ').length > 2 && flat.includes(` ${h.split(' ').slice(-2).join(' ')} `)), list = whole.length ? whole : tail
        if (list.length !== 1) continue
        const [c, head] = list[0], nums = body.map(([n, r]) => [n, r.get(c)?.v === '' || r.get(c)?.v == null ? NaN : Number(r.get(c).v)])
        if (nums.some(([, v]) => Number.isNaN(v)) || (!PLAIN.test(s) && COSTS.test(head))) continue
        const first = nums.reduce((a, b) => ((top ? b[1] > a[1] : b[1] < a[1]) ? b : a)), own = nums.find(([n]) => n === named[0][0])
        if (own[1] === first[1] || out.some((d) => d.head === head)) continue
        const round = (v) => Math.round(v * 1e4) / 1e4
        out.push({ row: own[0], head, name: `${top ? 'highest' : 'lowest'} ${head}`, clause: clause.trim(), words: `the ${top ? 'highest' : 'lowest'} ${head} is ${first[0]} with ${money(round(first[1]))}, and not ${own[0]} with ${money(round(own[1]))}`, said: own[1], holds: first[1], file: path.basename(file), path: file })
      }
    }
  }
  return out
}
// "The deck now has 4 slides total", and the file has 5.
const COUNTS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
function decks(said, files) {
  if (files.length !== 1) return []
  const holds = (require('./defects.cjs').unzip(files[0])?.names || []).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).length, N = `(\\d{1,3}|${COUNTS.slice(1).join('|')})`
  if (!holds) return []
  for (const clause of String(said).replace(/```[\s\S]*?(?:```|$)/g, ' ').split(/\r?\n|(?<=[.!?;])\s+/)) {
    const s = clean(clause).replace(/\s+/g, ' ')
    if (PAST.test(s) || /\b(?:had|if|should|could|would|will|before|original\w*|old|another|other|each|per|add\w*|remov\w*|first|last|next)\b/i.test(s)) continue
    const m = new RegExp(`\\b(?:deck|presentation|pptx|powerpoint|file|it)\\b (?:now |still )?(?:has|holds|contains|is|consists of) (?:now |still |exactly |a total of )*${N}[ -]slides?\\b(?! (?:on|about|with|for|that|in \\p{L}+ (?!total)))|\\b${N} slides (?:in )?total\\b|\\b(?:a )?total of ${N} slides\\b`, 'iu').exec(s)
    const v = m && (m[1] || m[2] || m[3]).toLowerCase(), n = v ? (COUNTS.includes(v) ? COUNTS.indexOf(v) : Number(v)) : holds
    if (n !== holds) return [{ name: 'slides', clause: clause.trim(), words: `the deck has ${holds} slide${holds === 1 ? '' : 's'}, and not ${n}`, said: n, holds, file: path.basename(files[0]), path: files[0] }]
  }
  return []
}
// The workbooks and documents that the steps of this job wrote and that are still there.
function written(steps, folder, kind = /\.(?:xlsx|docx)$/i) {
  const files = new Set()
  for (const s of steps) {
    if (!s.ok) continue
    let args = {}
    try { args = JSON.parse(s.args) } catch {}
    const list = [s.name === 'write' || s.name === 'edit' ? args.file_path : '', ...[...String(s.said).matchAll(/"(?:created|converted)":\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`))]
    const changed = /"fileChanges":\s*(\[(?:"(?:[^"\\]|\\.)*",?\s*)*\])/.exec(s.said)?.[1]
    // "changed budget.xlsx (sheet "Costs", 4 rows)": what stands behind the name is about the file and does not belong to it.
    try { for (const x of JSON.parse(changed || '[]')) if (/^(?:created|changed|updated)/i.test(x)) { const said = x.replace(/^\w+:?\s+/, ''), all = [...said.matchAll(/\.(?:xlsx|docx|pptx)(?= \(|$)/gi)].map((m) => said.slice(0, m.index + m[0].length)); list.push(all.find((f) => fs.existsSync(path.resolve(folder, f))) || said) } } catch {}
    for (const f of list) if (typeof f === 'string' && kind.test(f)) files.add(path.resolve(folder, f))
  }
  return [...files].filter((f) => { try { return fs.statSync(f).size < 3e6 } catch { return false } }).slice(-3)
}
// The ones that were only read. "Confirm the final total", and the answer named one that stands in no cell.
function looked(steps, folder) {
  const files = new Set()
  for (const s of steps) if (s.ok) {
    let args = {}
    try { args = JSON.parse(s.args) } catch {}
    for (const f of [args.file_path, args.file, args.path, ...[...String(args.code || '').matchAll(/["']([^"'\n]+\.(?:xlsx|docx))["']/gi)].map((m) => m[1])]) if (typeof f === 'string' && /\.(?:xlsx|docx)$/i.test(f)) files.add(path.resolve(folder, f))
  }
  return [...files].filter((f) => { try { return fs.statSync(f).size < 3e6 } catch { return false } }).slice(-3)
}
const money = (n) => (n < 0 ? '-' : '') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })
// "What are the total expenses of March?" has another answer than the line "Total expenses" of the whole year. Only who wants it confirmed means that line.
const SURE = /\b(?:confirm\w*|verif\w*|double[ -]?check\w*|re-?check\w*|make sure|validate\w*|bestätig\w*|überprüf\w*)\b/i, OTHER = /\b(?:if|without|except|excluding|only|would|instead|per|average|forecast|convert\w*|in (?:euros?|dollars|pounds)|wenn|ohne|nur)\b/i
async function find(said, steps, folder, signal, ask = '') {
  const deck = /\bslides?\b/i.test(said || '') ? decks(said, written(steps, folder, /\.pptx$/i)) : []
  if (!said || !/\d{2}/.test(said)) return deck
  const files = [], more = [], made = written(steps, folder), read = made.length || !SURE.test(ask) || OTHER.test(ask) ? [] : looked(steps, folder)
  // Two files that were only read can be two different months, so one of them alone says what is right.
  for (const file of read.length === 1 ? read : made) {
    try { if (made.length && /\.xlsx$/i.test(file)) { const sheets = require('./defects.cjs').grids(file); more.push(...crossed(said, sheets, file), ...ranked(said, sheets, file), ...days(said, sheets, file)) } } catch {}
    if (!lines(said).length) continue
    try { files.push({ file, text: (await require('./document-search.cjs').parts(file, signal)).list.map((p) => p.text.replace(/\nformulas: [^\n]*/g, '')).join('\n') }) } catch {}
  }
  return [...differs(said, files), ...more, ...deck]
}
const told = (list) => list.slice(0, 5).map((d) => (d.words ? `${d.words}, as ${d.file} shows, and you were going to say the opposite` : `${d.name}: you were going to say ${money(d.said)}, and ${d.file} has ${money(d.holds)}`)).join('; ')
// For the person, when the last answer still says something else than a file that nobody has changed since it was compared.
function warn(turn, said, folder) {
  const { list = [], at = 0 } = turn?.apart || {}, has = new Set([...String(said).matchAll(FIGURE)].map((m) => +m[1].replace(/,/g, '')))
  const open = list.filter((d) => { try { return (d.clause ? String(said).includes(d.clause) : has.has(Math.abs(d.said))) && fs.statSync(d.path || path.join(folder, d.file)).mtimeMs <= at } catch { return false } })
  return open.length ? '\n\n> **Look again:** ' + open.slice(0, 4).map((d) => (d.words ? `in ${d.file} ${d.words}` : `${d.name} is ${money(d.holds)} in ${d.file}, and this answer says ${money(d.said)}`)).join('; ') + '.' : ''
}
module.exports = { find, days, decks, ranked, differs, lines, crossed, written, looked, told, warn }
