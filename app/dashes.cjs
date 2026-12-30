'use strict'
// Local models put long dashes into almost every fifth answer, whatever the instructions say.
// Here they become the comma, colon or semicolon that a person would write. Code, quotes,
// words that come from the person or from a file, and scripts where the dash is grammar stay as they are.
const { StringDecoder } = require('node:string_decoder')
const DASH = /[ \t]*(?:[—―]+|(?<=[ \t])–(?=[ \t]|$))[ \t]*/
const WANTED = /\b(?:em|en|long)[ -]?dash/i
const AGAINST = /\b(?:no|not|dont|don'?t|don’t|without|avoid|stop|never|remove|skip|drop|less|fewer|quit|hate|dislike)\b/i
// "No em dashes or en dashes anywhere": then the one in "1–2" goes as well. "Use en dashes, not hyphens" wants them.
const NONE = /\b(?:no|not|dont|don['’]?t|without|avoid|stop|never|remove|skip|drop|quit)\b[^.!?\n]{0,60}\b(?:en|long|any|use)[ -]?dash/i
const ANY = /[ \t]*[—―–]+[ \t]*/
const AHEAD = 12, LINE = 40

const plain = (m) => typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map((p) => p?.text || '').join('\n') : ''
const flat = (s) => s.replace(/\s+/g, ' ')

// From one time, price, measure, day or month to another: there the dash means "to" and not a pause.
const CLOCK = /\d\s?[ap]\.?m\.?$|\b(?:noon|midnight)$/i, TILL = /^(?:\d{1,2}(?:[:.]\d\d)?\s?[ap]\.?m\b|noon\b|midnight\b)/i
const PRICE = /([$€£¥])\s?\d[\d.,]*[km]?$/i, MEASURE = /\d\s?(%|°[CF]?|[€£$¥]|\p{L}{1,3})$/u
const DAY = '(?:mon|tue|wed|thu|fri|sat|sun)[a-z]{0,6}', MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]{0,6}\\.?(?: \\d{1,2}(?:st|nd|rd|th)?)?(?:,? \\d{4})?'
const SPANS = [DAY, MONTH].map((x) => [new RegExp('(?:^|[^\\p{L}])' + x + '$', 'iu'), new RegExp('^' + x + '(?=$|[\\s*_]*(?:[.,;:)|]|\\d|$))', 'iu')])
const SINCE = /(?:^|\D)(?:1\d|20)\d\d$|\b\d{1,2}(?:\.? (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|\. \p{L}{3})\p{L}{0,6}$/iu, TODAY = /^(?:(?:present|current|now|today|ongoing|(?:1\d|20)\d\d)(?=[\s*_]*(?:[.,;:)|]|$))|\d{1,2}(?:\.? (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|\. \p{L}{3}))/iu
function range(said, next) {
  const a = said.replace(/[*_]+$/, ''), b = next.replace(/^[*_]+/, '')
  if (CLOCK.test(a) && TILL.test(b)) return true
  const price = PRICE.exec(a)?.[1], unit = MEASURE.exec(a)?.[1]
  if (price && b.startsWith(price) && /^.\s?\d/.test(b)) return true
  if (unit && /^\d[\d.,]*\s?(%|°[CF]?|[€£$¥]|\p{L}+)/u.exec(b.replace(/^-/, ''))?.[1] === unit) return true
  // "Jan 2020 – Present", "5 January – 10 February"
  if (SINCE.test(a) && TODAY.test(b)) return true
  return SPANS.some(([from, to]) => from.test(a) && to.test(b))
}

// What stands in place of one dash. "line" is the line up to it, "next" the text behind it.
function instead(line, dash, next, none) {
  if (none) {
    // "It was –5 degrees" keeps its minus.
    if (/^\s*–$/.test(dash) && (!/\s/.test(dash) || /^[\d$€£.]/.test(next))) return dash.replace('–', '-')
    return instead(line, dash, next).replace(/–/g, '-')
  }
  const said = line.trimEnd()
  if (/\|$/.test(said) && /^\||^$/.test(next)) return ' - '
  if (!said) return '- '
  if (/^\s*(?:[-*+>]|\d{1,3}[.)])$/.test(line.trimEnd()) || /^[\s*_>#-]*$/.test(said)) return dash.startsWith(' ') ? ' ' : ''
  if (/\d$/.test(said) && /^\d/.test(next)) {
    if (/\d:\d\d$/.test(said) && /^\d?\d:\d\d/.test(next)) return ' to '
    if (!/\s/.test(dash)) return '–'
    if (dash.includes('–')) return dash
    if (/^\d+(?=\s*(?:[.,;:)|]|$))/.test(next)) return ' to '
  }
  const en = /^\s+–\s+$/.test(dash)
  // A minus in a formula: "Profit = Revenue – Cost", "(x – 2)".
  if (en && (/ =|= /.test(said + '|' + next.slice(0, LINE)) || (/\([^()\s]+$/.test(said) && /^[^()\s]+\)/.test(next)))) return ' - '
  if (range(said, next)) return ' to '
  if (/^[)\]}.,;:!?]/.test(next)) return ''
  if (/[,;:(\[]$/.test(said)) return ' '
  const mark = /^(\s*(?:[-*+]|\d{1,3}[.)])\s+|\s*#{1,6}\s+|\s*(?=\*\*|`|\[))(.*)$/s.exec(said)
  const words = (mark ? mark[2] : '').replace(/`[^`]*`|\*\*[^*]*\*\*|\[[^\]]*\]\([^)]*\)/g, 'x').trim().split(/\s+/).filter(Boolean).length
  if (mark && words <= 4 && !/[.!?:]\**\s/.test(mark[2]) && next) return ': '
  // "Oslo – Bergen", "S – XL"
  if (en && !mark && /(?:^|[^\p{L}\p{N}])\p{Lu}[\p{L}\p{N}]*$/u.test(said) && /^\p{Lu}/u.test(next)) return dash
  if (!next) return ','
  const sentence = said.split(/[.!?:;]\s/).at(-1)
  if (sentence.trim().split(/\s+/).length >= 4 && /^(?:it|they|we|you|I|he|she|there)(?:['’]\w+)?\s/.test(next)) return '; '
  return ', '
}

function cleaner(source = '', none = false) {
  let held = '', line = '', code = false
  const seen = typeof source === 'function' ? source : () => source
  const pass = (s) => {
    for (const part of s.split(/(?<=\n)/)) {
      line += part
      if (!part.endsWith('\n')) continue
      if (/^\s*(?:```|~~~)/.test(line)) code = !code
      line = ''
    }
    return s
  }
  const stays = (dash, next) => {
    if (code || /^\s*(?:```|~~~)/.test(line)) return true
    if ((line.match(/`/g) || []).length % 2) return true
    if (none) return false
    if ((line.match(/"/g) || []).length % 2) return true
    if (line.lastIndexOf('“') > line.lastIndexOf('”')) return true
    const near = /(\p{L})\P{L}*$/u.exec(line.slice(-24))?.[1], far = /^\P{L}{0,8}(\p{L})/u.exec(next)?.[1]
    if ([near, far].some((x) => x && !/\p{Script=Latin}/u.test(x))) return true
    // "powershell —enc" in a log: the dash in front of an option is the trick itself, whatever stands around it here.
    const option = /^\s+\S+$/.test(dash) && /^\p{L}[\p{L}\d]*/u.exec(next)?.[0]
    if (option && seen().includes(flat(/\S*$/.exec(line)[0] + dash + option))) return true
    const own = flat(line.slice(-AHEAD) + dash + next.split('\n')[0].slice(0, AHEAD)).trim()
    return line.trim().length >= 4 && own.length > 10 && seen().includes(own)
  }
  const run = (all) => {
    let out = ''
    for (;;) {
      const at = (none ? ANY : DASH).exec(held)
      if (!at) {
        // Spaces at the end may belong to a dash that comes with the next piece.
        const to = all ? held.length : held.search(/[ \t]*$/)
        out += pass(held.slice(0, to))
        held = held.slice(to)
        return out
      }
      const next = held.slice(at.index + at[0].length)
      if (!all && next.length < (at[0].includes('–') ? LINE : AHEAD) && !next.includes('\n')) {
        out += pass(held.slice(0, at.index))
        held = held.slice(at.index)
        return out
      }
      out += pass(held.slice(0, at.index))
      const here = next.split('\n')[0]
      out += pass(stays(at[0], next) ? at[0] : next ? instead(line, at[0], here, none).replace(/\s+$/, (s) => (here ? s : '')) : '')
      held = next
    }
  }
  return { push: (s) => ((held += s), run(false)), end: () => run(true) }
}
const clean = (s, source) => { const c = cleaner(source); return c.push(s) + c.end() }

// Where the text of the person and of the files comes from. Built only when a dash shows up.
function sources(messages) {
  let all
  return () => (all ??= flat((messages || []).filter((m) => m?.role === 'user' || m?.role === 'tool').map(plain).join('\n')))
}
const request = (messages) => require('./places.cjs').typed(plain((messages || []).findLast((m) => m?.role === 'user' && !/^\s*</.test(plain(m)))))
const wanted = (messages) => {
  const ask = request(messages)
  return WANTED.test(ask) && !AGAINST.test(ask)
}

async function* guard(stream, messages) {
  if (wanted(messages)) return yield* stream
  yield* rewrite(stream, cleaner(sources(messages), NONE.test(request(messages))))
}
// Leads the words of an answer through a cleaner and leaves everything else in the stream as it is.
async function* rewrite(stream, c) {
  const dec = new StringDecoder('utf8')
  let wait = '', like
  const packet = (content) => 'data: ' + JSON.stringify({ ...(like || {}), choices: [{ index: 0, delta: { content }, finish_reason: null }] }) + '\n\n'
  const line = function* (raw) {
    const data = raw.startsWith('data:') ? raw.slice(5).trim() : ''
    let p
    try { p = data && data !== '[DONE]' ? JSON.parse(data) : null } catch {}
    const choice = p?.choices?.[0], said = choice?.delta?.content
    if (p?.choices) { const { choices, usage, ...rest } = p; like = rest }
    const over = choice?.finish_reason || choice?.delta?.tool_calls || data === '[DONE]'
    if (typeof said === 'string' && said) {
      const out = c.push(said) + (over ? c.end(choice.finish_reason) : '')
      if (out === said) return yield raw + '\n\n'
      const others = Object.keys(choice.delta).some((k) => k !== 'content')
      if (out || others || over) yield 'data: ' + JSON.stringify({ ...p, choices: [{ ...choice, delta: { ...choice.delta, content: out } }] }) + '\n\n'
      return
    }
    if (over) { const rest = c.end(choice?.finish_reason); if (rest) yield packet(rest) }
    yield raw + '\n\n'
  }
  for await (const chunk of stream) {
    wait += typeof chunk === 'string' ? chunk : dec.write(chunk)
    for (let at; (at = wait.search(/\r?\n\r?\n/)) >= 0; ) {
      const raw = wait.slice(0, at)
      wait = wait.slice(at).replace(/^\r?\n\r?\n/, '')
      if (raw) yield* line(raw)
    }
  }
  if (wait.trim()) yield* line(wait)
  const rest = c.end()
  if (rest) yield packet(rest)
}
module.exports = { clean, cleaner, guard, rewrite, sources, wanted }
