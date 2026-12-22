'use strict'
// Use a bounded response for a routine public page summary, never for a tool,
// a file, a code sample, a compaction or an explicitly long answer.
const { StringDecoder } = require('node:string_decoder')
const { text } = require('./structured-write.cjs')
function plan(turn, style) {
  const i = turn?.integrationIntent,
    evidence = turn?.webEvidence
  if (!i || i.statusOnly?.length || i.select !== 'browse_page' || !turn.webProposed) return
  if (!evidence?.quote || !evidence.url || evidence.error) {
    return {
      notice:
        i.webCancelled || /cancel|declined|denied/i.test(evidence?.error || '')
          ? 'Page request cancelled. No summary was generated.'
          : i.unresolvedLink
            ? 'I could not identify that link on the page. Paste its URL or the exact link text.'
            : 'I could not verify the page. Check the address or paste the relevant text.',
    }
  }
  const q = i.text.replace(/https?:\/\/\S+/gi, '')
  if (
    /\b(?:verbatim|exact(?:ly)?|raw|quote|json|csv|xml|code block|example code|format as|long|report|write|translate|full|in detail|thorough|detailed|comprehensive|step by step|table|\d+ words)\b/i.test(
      q,
    )
  )
    return
  const words = /\b(?:brief|short|quick|tl;?dr|sum it up|gist|one sentence)\b/i.test(q)
    ? 40
    : style === 'concise'
      ? 48
      : style === 'detailed'
        ? 148
        : 84
  const url = require('./sources.cjs').permitted(evidence.url).href
  return { url, words, partial: !!evidence.partial, source: evidence.quote, question: q }
}
function unsupportedCount(answer, source) {
  const numbers = [
    'zero',
    'one',
    'two',
    'three',
    'four',
    'five',
    'six',
    'seven',
    'eight',
    'nine',
    'ten',
    'eleven',
    'twelve',
  ]
  const normalize = (s) =>
    s
      .toLowerCase()
      .replace(/\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/g, (w) =>
        String(numbers.indexOf(w)),
      )
  const text = normalize(source)
  for (const m of normalize(answer).matchAll(
    /\b(\d+(?:,\d{3})*(?:\.\d+)?)\s+(?!(?:of|is|can|in|or|the|and|to)\b)[a-z][a-z-]{2,}\b/g,
  )) {
    if (!text.match(/\b\d+(?:,\d{3})*(?:\.\d+)?\b/g)?.includes(m[1])) return true
  }
  return false
}
function quoted(plan) {
  const words = (s) =>
    new Set(
      s
        .toLowerCase()
        .match(/[a-z]{4,}/g)
        ?.map((w) => w.replace(/s$/, '')) || [],
    )
  const keys = words(plan.question || '')
  const score = (s) => [...words(s)].filter((w) => keys.has(w)).length
  const best = plan.source
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length > 30 &&
        s.length < 420 &&
        /[a-z]/.test(s) &&
        /[.!?]$/.test(s) &&
        !/[<>{}\x00-\x08\u202a-\u202e\u2066-\u2069]|https?:/i.test(s),
    )
    .sort((a, b) => score(b) - score(a))[0]
  return best
    ? 'From the page\n\n> ' + best.replace(/[\\\[\]*_~`]/g, (m) => '\\' + m)
    : 'The page does not establish the number in the draft answer. Check the source for details.'
}
function finish(raw, plan) {
  // A malformed reasoning boundary must never be exposed as ordinary prose.
  if (/<\/?(?:think|tool_call|function[=>]|parameter[=>])|<\|im_/i.test(raw))
    return (
      'The model returned an invalid response. Open the source to check the page.\n\nSource · ' + plan.url
    )
  let body = raw.trim()
  // Only the desktop supplies the source link, from a completed retrieval.
  body = body
    .replace(/\[([^\]\n]{1,100})\]\(https?:\/\/[^\s)]+\)/gi, '$1')
    .replace(/^(?:\s*(?:source|url|link|reference)s?\s*[:·-]\s*)?https?:\/\/\S+\s*$/gim, '')
    .replace(/https?:\/\/\S+/gi, '')
    .trim()
  const seen = new Set(),
    lines = []
  for (const block of body.split(/\n+/)) {
    const key = block.trim().replace(/\s+/g, ' ').toLowerCase()
    if (!key) continue
    if (key.length > 22 && seen.has(key)) break
    seen.add(key)
    lines.push(block.trim())
  }
  body = lines.join('\n')
  const words = [...body.matchAll(/\S+/g)]
  if (words.length > plan.words) {
    const head = body.slice(0, words[plan.words].index).trim()
    const end = [...head.matchAll(/[.!?](?=\s|$)/g)].at(-1)?.index
    body = end >= 16 ? head.slice(0, end + 1) : head + '…'
  }
  if (!plan.comparison && plan.source && unsupportedCount(body, plan.source)) body = quoted(plan)
  if (!body) body = 'I could not produce a reliable summary. Open the source to check the page.'
  if (plan.comparison)
    return (
      body +
      '\n\n' +
      (plan.partial ? 'Sources · excerpts' : 'Sources') +
      '\n\n' +
      (plan.local ? 'Project file · ' + plan.local.replace(/[^a-z0-9 ._\\/-]/gi, '') + '  \n' : '') +
      plan.urls.join('  \n')
    )
  return body + '\n\n' + (plan.partial ? 'Source excerpt' : 'Source') + ' · ' + plan.url
}
async function* collect(incoming, plan) {
  let carry = '',
    body = '',
    done = false,
    usage
  const decoder = new StringDecoder('utf8')
  outer: for await (const chunk of incoming) {
    carry += decoder.write(Buffer.from(chunk))
    let index
    while ((index = carry.indexOf('\n')) >= 0) {
      const row = carry.slice(0, index).trim()
      carry = carry.slice(index + 1)
      if (!row.startsWith('data:')) continue
      if (row.slice(5).trim() === '[DONE]') break outer
      let packet
      try {
        packet = JSON.parse(row.slice(5))
      } catch {
        continue
      }
      if (packet.usage) usage = packet.usage
      const choice = packet.choices?.[0]
      if (choice?.finish_reason) done = true
      const delta = choice?.delta?.content
      if (typeof delta !== 'string' || !delta) continue
      body += delta
      if (/<\/?(?:think|tool_call)[ >]/i.test(body) || body.length > 6000) break outer
      if (body.length > 100 && /\s|[.!?]$/.test(delta)) {
        const start = body.trimStart().slice(0, 70)
        const again = body.indexOf(start, body.indexOf(start) + 70)
        if (again >= 0) {
          body = body.slice(0, again)
          done = true
          break outer
        }
        if (body.trim().split(/\s+/).length > plan.words + 8) {
          done = true
          break outer
        }
      }
    }
  }
  yield text(finish(done ? body : '', plan), usage)
}
module.exports = { plan, collect, finish, unsupportedCount }
