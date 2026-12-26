'use strict'
const { StringDecoder } = require('node:string_decoder')
const guidance = {
  concise:
    'Be concise by default. Lead with the answer. Aim for one to four sentences for routine questions and a short list for steps. Omit recaps, unnecessary background and follow-up offers.',
  standard:
    'Answer directly. For ordinary questions give one short paragraph or a few steps. Usually stay under 100 words. Omit repeated conclusions, unrelated security commentary and closing offers.',
  detailed:
    'Give the answer first, then provide focused evidence, the reasoning behind the conclusion, and meaningful caveats. Aim for under 300 words on ordinary questions. Omit background, repetition and closing offers. Short questions still deserve short answers.',
}
function style(messages, value, mode, max = 4096, level = 2) {
  if (mode === 'internal' || messages[0]?.role !== 'system' || typeof messages[0].content !== 'string') return
  const tip = Object.hasOwn(guidance, value) ? guidance[value] : guidance.standard
  const reserved = Math.min([0, 128, 512, 3072][level] || 0, Math.floor(max * 0.66))
  const words = Math.min(
    value === 'concise' ? 60 : value === 'detailed' ? 300 : 160,
    Math.floor((max - reserved) * 0.4),
  )
  const lengthHint =
    words < 160 ? ' Keep an ordinary answer under ' + words + ' words. Do not start extra sections.' : ''
  messages[0].content +=
    '\n' +
    tip +
    lengthHint +
    ' Follow the user’s requested length and format first. Preserve complete requested code, reports, exact text and important warnings. What was saved to a file is not repeated in the reply: name the file. Avoid repeating previous answers, tool catalogs and internal instructions.'
}
// Catch a long section that follows itself at once, and short ones repeated three times. A chorus, a
// training day or a letter that comes back later is no loop.
// Exact output, deliberate repetitions, code, tool arguments and reasoning are exempt.
function repeating(text) {
  if (text.length >= 350) {
    const sample = text.slice(-164)
    const at = text.lastIndexOf(sample, text.length - 328)
    if (at >= 0 && /[.!?]\s|\n\n/.test(sample) && sample.split(/\s+/).length > 16) {
      const n = text.length - 164 - at
      if (n >= 400 && text.slice(-n) === text.slice(-2 * n, -n)) return true
      // In a loop with a counter no two rounds are the same. A week has seven days, and few people write a dozen equal letters.
      if (text.split(sample).length > 13) return true
    }
  }
  if (text.length < 384) return false
  const end = text.length,
    last = text.slice(-36)
  for (
    let p = text.lastIndexOf(last, end - 36 - 128);
    p >= 0 && end - 36 - p <= 2048;
    p = text.lastIndexOf(last, p - 1)
  ) {
    const n = end - 36 - p
    if (n * 3 > end) break
    const piece = text.slice(-n)
    if (
      piece === text.slice(-2 * n, -n) &&
      piece === text.slice(-3 * n, -2 * n) &&
      piece.trim().length >= 104 &&
      /\p{L}/u.test(piece)
    )
      return true
    if (!p) break
  }
  return false
}
// The same address, number or line again without an end. A board of equal cells or a table of zeros is over long before
// 150 rounds or 6,000 characters, so this also holds inside code and data.
// `tool` names the tool whose call is written. A page may hold a dozen equal cards, and empty rows, zeros, equal boxes and
// the cells of a workbook go on three times as long before they count as endless.
function stuck(text, tool = '') {
  const end = text.length, last = text.slice(-64)
  if (end < 2064) return false
  for (let p = text.lastIndexOf(last, end - 65); p >= 0 && end - 64 - p <= 2048; p = text.lastIndexOf(last, p - 1)) {
    const n = end - 64 - p, long = Math.min(Math.max(2000, 150 * n), Math.max(6000, (tool ? 20 : 4) * n))
    const goes = (size) => end >= size + n && text.slice(-size) === text.slice(-size - n, -n)
    if (goes(long)) return !tool || !cells(text.slice(-n), tool) || goes(3 * long)
    if (!p) break
  }
  return false
}
// Cells have signs around them, so a run of zeros or of one sign is none. Outside of a workbook only empty ones count: no letter and no
// other digit than 0 beside tags, escapes, &nbsp; and null. The piece is turned first, so that no word or tag is cut at its edge.
function cells(piece, tool) {
  const at = Math.max(0, piece.includes('<') ? piece.indexOf('<') : piece.search(/[^\p{L}\d]/u)), bare = (piece.slice(at) + piece.slice(0, at)).replace(/\\./g, ' ')
  return piece.length > 1 && /[^\s\p{L}\d]/u.test(bare) && (tool === 'doc_analytics' || !/[\p{L}1-9]/u.test(bare.replace(/<[^<>]*>|&#?\w+;|\b(?:null|None|NaN|true|false)\b/g, ' ')))
}
// What is watched in the answer: nothing where a repetition was asked for, only endless loops in exact output and data, or both.
// In a call, a number of equal lines counts as well: "200 times", "300 identical rows", "200 mal".
const MANY = /\b\d{2,}[ -]?(?:times|copies|mal|(?:identical|repeated|duplicate|gleiche|identische|doppelte|leere)\w*)\b/i
function enabled(messages, call) {
  const last = messages.findLast(
    (m) =>
      m.role === 'user' &&
      !/^\s*<[^>]*(?:reminder|context|environment)/i.test(
        typeof m.content === 'string' ? m.content : m.content?.[0]?.text || '',
      ),
  )
  const q = require('./places.cjs').typed(
    typeof last?.content === 'string' ? last.content : (last?.content || []).map((p) => p.text).join(' '))
  if (/<\/?think>|\b(?:repeat|same line|duplicate)\b|\b\d{2,} ?(?:x|×|by) ?\d{2,}\b|\b\d{2,} (?:empty|blank|equal) /i.test(q) || (call && MANY.test(q))) return false
  return /\b(?:verbatim|exact(?:ly)?|literal|(?<!\.)csv|reproduce|transcribe|(?<!\.)json|(?<!\.)xml|template|raw data)\b/i.test(q) ? 'endless' : true
}
// Some local templates send a separate reasoning channel, then emit a second
// closing delimiter and replay the answer. Only suppress an isolated delimiter
// in prose. Hold possible split markers, never whole answers or tool calls.
function answerText() {
  let printed = '',
    pending = '',
    replay = null,
    literal = false
  function send(s) {
    const edge = printed.slice(-2) + s
    if (edge.includes('\x60\x60\x60') || edge.includes('~~~') || printed.length + s.length > 65536)
      literal = true
    if (!literal) printed += s
    return s
  }
  function push(s, final = false) {
    let part = pending + s
    pending = ''
    if (literal) return part
    if (replay !== null) {
      const rest = part.trimStart()
      if (!final && rest.length <= replay.length && replay.startsWith(rest)) {
        pending = part
        return ''
      }
      const repeated =
        replay &&
        rest.startsWith(replay) &&
        (rest.length === replay.length || /^\s/.test(rest.slice(replay.length)))
      part = repeated ? rest.slice(replay.length) : rest
      replay = null
    }
    const marker = '</think>'
    for (let i = part.indexOf('<'); i >= 0; i = part.indexOf('<', i + 1)) {
      const before = part.slice(0, i),
        after = part.slice(i)
      if (!/(?:^|\n)[ \t]*$/.test(printed.slice(-80) + before) || /~~~|\x60\x60\x60/.test(before)) continue
      if (!final && (marker.startsWith(after.toLowerCase()) || /^<\/think>[ \t]*\r?$/i.test(after))) {
        pending = after
        return send(before)
      }
      const matched = /^<\/think>[ \t]*(?:\r?\n|$)/i.exec(after)
      if (!matched) continue
      const current = send(before)
      replay = printed.trim()
      return current + push(after.slice(matched[0].length), final)
    }
    return send(part)
  }
  return push
}
async function* protect(source, onLoop, watch = true) {
  const clean = answerText()
  let separate = false
  let tail = '',
    carry = '',
    count = 0,
    skip = false,
    exact = watch !== true,
    fences = 0
  const decoder = new StringDecoder('utf8')
  for await (const chunk of source) {
    carry += decoder.write(Buffer.from(chunk))
    let end
    while ((end = carry.indexOf('\n')) >= 0) {
      let row = carry.slice(0, end + 1)
      carry = carry.slice(end + 1)
      if (row.startsWith('data:')) {
        let packet
        try {
          packet = JSON.parse(row.slice(5))
        } catch {}
        const c = packet?.choices?.[0],
          d = c?.delta
        if (d?.reasoning_content || d?.reasoning) separate = true
        const done = !!(
          d?.tool_calls?.length ||
          d?.function_call ||
          c?.finish_reason ||
          row.slice(5).trim() === '[DONE]'
        )
        if (separate && watch === true) {
          if (typeof d?.content === 'string') {
            const value = clean(d.content, done)
            if (value !== d.content) {
              d.content = value
              row = 'data: ' + JSON.stringify(packet) + '\n'
            }
          } else if (done) {
            const content = clean('', true)
            if (content)
              yield 'data: ' +
                JSON.stringify({
                  ...(packet || {}),
                  choices: [{ index: 0, delta: { content }, finish_reason: null }],
                }) +
                '\n\n'
          }
        }
        if (done) separate = false
        if (done) skip = true
        if (!skip && typeof d?.content === 'string') {
          // Two rounds of a long answer have to fit.
          const before = tail.slice(-2)
          fences += (before + d.content).split(/`{3}|~{3}/).length - 1
          tail = (tail + d.content).slice(-13000)
          count += d.content.length
          if (fences) exact = true
          if (tail.includes('<tool_call>')) skip = true
          if (!skip && count >= 32) {
            count = 0
            if (stuck(tail) || (!exact && repeating(tail))) {
              onLoop?.()
              const format = (delta, finish_reason) =>
                'data: ' +
                JSON.stringify({ ...packet, choices: [{ index: 0, delta, finish_reason }] }) +
                '\n\n'
              yield format(
                {
                  content:
                    (fences % 2 ? '\n```' : '') +
                    '\n\n*FinalCommand stopped this reply because it began repeating. Check any completed steps before asking for the next one.*',
                },
                null,
              ) +
                format({}, 'stop') +
                'data: [DONE]\n\n'
              return
            }
          }
        }
      }
      yield row
    }
  }
  carry += decoder.end()
  if (carry) yield carry
}
module.exports = { style, enabled, protect, repeating, stuck }
