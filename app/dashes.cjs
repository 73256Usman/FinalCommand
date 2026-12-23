'use strict'
// Local models put long dashes into almost every fifth answer, whatever the instructions say.
// Here they become the comma, colon or semicolon that a person would write. Code, quotes,
// words that come from the person or from a file, and scripts where the dash is grammar stay as they are.
const { StringDecoder } = require('node:string_decoder')
const DASH = /[ \t]*(?:[—―]+|(?<=[ \t])–(?=[ \t]|$))[ \t]*/
const WANTED = /\b(?:em|en|long)[ -]?dash/i
const AGAINST = /\b(?:no|not|dont|don'?t|don’t|without|avoid|stop|never|remove|skip|drop|less|fewer|quit|hate|dislike)\b/i
const AHEAD = 12

const plain = (m) => typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map((p) => p?.text || '').join('\n') : ''
const flat = (s) => s.replace(/\s+/g, ' ')

// From one time, price, measure, day or month to another: there the dash means "to" and not a pause.
const CLOCK = /\d\s?[ap]\.?m\.?$|\b(?:noon|midnight)$/i, TILL = /^(?:\d{1,2}(?:[:.]\d\d)?\s?[ap]\.?m\b|noon\b|midnight\b)/i
const PRICE = /([$€£¥])\s?\d[\d.,]*[km]?$/i, MEASURE = /\d\s?(%|°[CF]?|[€£$¥]|\p{L}{1,3})$/u
const DAY = '(?:mon|tue|wed|thu|fri|sat|sun)[a-z]{0,6}', MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]{0,6}\\.?(?: \\d{1,2}(?:st|nd|rd|th)?)?(?:,? \\d{4})?'
const SPANS = [DAY, MONTH].map((x) => [new RegExp('(?:^|[^\\p{L}])' + x + '$', 'iu'), new RegExp('^' + x + '(?=$|[\\s*_]*(?:[.,;:)|]|\\d|$))', 'iu')])
function range(said, next) {
  const a = said.replace(/[*_]+$/, ''), b = next.replace(/^[*_]+/, '')
  if (CLOCK.test(a) && TILL.test(b)) return true
  const price = PRICE.exec(a)?.[1], unit = MEASURE.exec(a)?.[1]
  if (price && b.startsWith(price) && /^.\s?\d/.test(b)) return true
  if (unit && /^\d[\d.,]*\s?(%|°[CF]?|[€£$¥]|\p{L}+)/u.exec(b)?.[1] === unit) return true
  return SPANS.some(([from, to]) => from.test(a) && to.test(b))
}

// What stands in place of one dash. "line" is the line up to it, "next" the text behind it.
function instead(line, dash, next) {
  const said = line.trimEnd()
  if (/\|$/.test(said) && /^\||^$/.test(next)) return ' - '
  if (!said) return '- '
  if (/^\s*(?:[-*+>]|\d{1,3}[.)])$/.test(line.trimEnd()) || /^[\s*_>#-]*$/.test(said)) return dash.startsWith(' ') ? ' ' : ''
  if (/\d$/.test(said) && /^\d/.test(next)) {
    if (/\d:\d\d$/.test(said) && /^\d?\d:\d\d/.test(next)) return ' to '
    if (!/\s/.test(dash)) return '–'
    if (dash.includes('–')) return dash
  }
  if (range(said, next)) return ' to '
  if (/^[)\]}.,;:!?]/.test(next)) return ''
  if (/[,;:(\[]$/.test(said)) return ' '
  const mark = /^(\s*(?:[-*+]|\d{1,3}[.)])\s+|\s*#{1,6}\s+|\s*(?=\*\*|`|\[))(.*)$/s.exec(said)
  const words = (mark ? mark[2] : '').replace(/`[^`]*`|\*\*[^*]*\*\*|\[[^\]]*\]\([^)]*\)/g, 'x').trim().split(/\s+/).filter(Boolean).length
  if (mark && words <= 4 && !/[.!?:]\**\s/.test(mark[2]) && next) return ': '
  if (!next) return ','
  const sentence = said.split(/[.!?:;]\s/).at(-1)
  if (sentence.trim().split(/\s+/).length >= 4 && /^(?:it|they|we|you|I|he|she|there)(?:['’]\w+)?\s/.test(next)) return '; '
  return ', '
}

function cleaner(source = '') {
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
    if ((line.match(/`/g) || []).length % 2 || (line.match(/"/g) || []).length % 2) return true
    if (line.lastIndexOf('“') > line.lastIndexOf('”')) return true
    const near = /(\p{L})\P{L}*$/u.exec(line.slice(-24))?.[1], far = /^\P{L}{0,8}(\p{L})/u.exec(next)?.[1]
    if ([near, far].some((x) => x && !/\p{Script=Latin}/u.test(x))) return true
    const own = flat(line.slice(-AHEAD) + dash + next.split('\n')[0].slice(0, AHEAD)).trim()
    return line.trim().length >= 4 && own.length > 10 && seen().includes(own)
  }
  const run = (all) => {
    let out = ''
    for (;;) {
      const at = DASH.exec(held)
      if (!at) {
        // Spaces at the end may belong to a dash that comes with the next piece.
        const to = all ? held.length : held.search(/[ \t]*$/)
        out += pass(held.slice(0, to))
        held = held.slice(to)
        return out
      }
      const next = held.slice(at.index + at[0].length)
      if (!all && next.length < AHEAD && !next.includes('\n')) {
        out += pass(held.slice(0, at.index))
        held = held.slice(at.index)
        return out
      }
      out += pass(held.slice(0, at.index))
      const here = next.split('\n')[0]
      out += pass(stays(at[0], next) ? at[0] : next ? instead(line, at[0], here).replace(/\s+$/, (s) => (here ? s : '')) : '')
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
const wanted = (messages) => {
  const ask = plain((messages || []).findLast((m) => m?.role === 'user'))
  return WANTED.test(ask) && !AGAINST.test(ask)
}

async function* guard(stream, messages) {
  if (wanted(messages)) return yield* stream
  const c = cleaner(sources(messages)), dec = new StringDecoder('utf8')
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
      const out = c.push(said) + (over ? c.end() : '')
      if (out === said) return yield raw + '\n\n'
      const others = Object.keys(choice.delta).some((k) => k !== 'content')
      if (out || others || over) yield 'data: ' + JSON.stringify({ ...p, choices: [{ ...choice, delta: { ...choice.delta, content: out } }] }) + '\n\n'
      return
    }
    if (over) { const rest = c.end(); if (rest) yield packet(rest) }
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
module.exports = { clean, cleaner, guard, sources, wanted }
