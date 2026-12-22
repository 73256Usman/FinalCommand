'use strict'
// Classify a copy of the request. Never correct the user's content, paths or search terms.
// The spelling hints may suggest a read, never authorize a change.
const words = [
  'read',
  'summarize',
  'summarise',
  'browse',
  'search',
  'website',
  'online',
  'github',
  'repository',
  'settings',
  'check',
  'look',
  'document',
  'explain',
  'research',
  'review',
  'spreadsheet',
  'connected',
  'results',
  'available',
]
function near(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i)
  if (a.length < b.length) return a.slice(i) === b.slice(i + 1)
  return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)
}
function normalize(text) {
  const s = text
    .toLowerCase()
    .replaceAll('’', "'")
    .replace(/\b(?:dont|do nt|dnt)\b/g, 'do not')
    .replace(/\b(?:lmk|lemme know)\b/g, 'tell me')
    .replace(/\b(?:can|could|would) u\b/g, 'can you')
    .replace(/\b(?:pls|plz)\b/g, 'please')
    .replace(/\b(?:whats|wats)\b/g, 'what is')
    .replace(/\b(?:abt)\b/g, 'about')
    .replace(/\bwhos\b/g, 'who is')
  if (s.length > 600 || s.includes('`')) return s
  return s.replace(/https?:\/\/\S+|\S*[.:\\\/@_]\S*|[a-z]{4,13}/g, (w) => {
    if (
      !/^[a-z]{4,13}$/.test(w) ||
      words.includes(w) ||
      [
        'browser',
        'setting',
        'repositories',
        'reader',
        'researcher',
        'reviews',
        'reviewer',
        'websites',
        'checks',
        'documents',
        'looked',
        'lookin',
        'looks',
        'searches',
        'checking',
        'result',
        'connects',
        'eyes',
        'locked',
      ].includes(w)
    )
      return w
    const match = words.filter((b) => near(w, b))
    if (match.length !== 1 || (match[0].length <= 5 && w.length !== match[0].length && w !== 'chek')) return w
    return match[0]
  })
}
function advice(text) {
  const s = normalize(text).replace(/https?:\/\/\S+/g, ' URL ')
  if (
    /\b(?:just (?:explain|tell me how)|explain only|only explain|no tools|do not (?:actually |ever )?(?:use (?:any )?tools|do anything|open anything|take (?:any )?action)|no actions?)\b/.test(
      s,
    )
  )
    return true
  if (/\b(?:then|and (?:can you |please )?(?:run|make|check|read|write|open|search|do|create))\b/.test(s))
    return false
  return (
    /\b(?:how (?:can|do|would|should|could) (?:i|we)|what (?:happens|would happen) if|how (?:does|would) (?:it|that|this|the app|finalcommand)|(?:show|tell|teach) me how to)\b/.test(
      s,
    ) &&
    !/\b(?:in (?:this|my|the) (?:repo|code|file|program|project)|using (?:this|the) (?:page|source)|check (?:my|the|this)|search the web)\b|URL/.test(
      s,
    )
  )
}
const raw = (m) =>
  typeof m?.content === 'string'
    ? m.content
    : Array.isArray(m?.content)
      ? m.content.map((x) => x.text || '').join('\n')
      : ''
// Only resolve an explicit reference to a recent structured web tool result in this chat.
// Never treat assistant prose, attached text or a checkpoint as a verified destination.
function related(messages, intent) {
  const s = normalize(intent.text)
  if (
    !intent.explicit ||
    intent.select ||
    s.length > 280 ||
    /https?:|[\\@]|\b(?:push|write|delete|send|open my|change|install|login|sign in|search|execute|email|edit|command|download|save|run|password|token|never|skip|avoid)\b/.test(
      s,
    )
  )
    return
  const order = s.match(
    /\b(first|second|third|fourth|fifth|sixth|[1-6](?:st|nd|rd|th)?) (?:result|link|one|source)s?\b/,
  )
  const named = /\b(?:follow|open|visit|click)\s+(?:on\s+)?(?:the\s+)?[^!?\n]{1,80}?\s+link\b/i.test(s)
  if (!order && !named) return
  if (
    !/\b(?:read|look at|tell me|check|browse|open|follow|summari[sz]e|visit|click|what about|how about)\b/.test(
      s,
    )
  )
    return
  const index = messages.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(raw(m)))
  for (let j = index - 1; j >= Math.max(0, index - 22); j--) {
    const m = messages[j]
    if (m.role === 'user' && !/^\s*</.test(raw(m))) break
    if (m.role !== 'tool') continue
    const call = messages
      .slice(0, j)
      .findLast(
        (a) => a.role === 'assistant' && m.tool_call_id && a.tool_calls?.some((t) => t.id === m.tool_call_id),
      )
    const name = call?.tool_calls?.find((t) => t.id === m.tool_call_id)?.function?.name
    if (!['browse_page', 'search_sources'].includes(name)) return
    try {
      const data = JSON.parse(raw(m))
      if (data.error) return
      let url
      if (order && name === 'search_sources' && Array.isArray(data.results)) {
        const ord =
          Number.parseInt(order[1]) ||
          ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth'].indexOf(order[1])
        url = data.results[ord - 1]?.url
      } else if (
        named &&
        !order &&
        name === 'browse_page' &&
        Array.isArray(data.links) &&
        typeof data.quote === 'string'
      ) {
        const hits = data.links.filter(
          (a) =>
            typeof a.title === 'string' &&
            a.title.trim() &&
            s.includes(' ' + a.title.toLowerCase() + ' link'),
        )
        if (hits.length === 1) url = hits[0].url
      }
      if (typeof url === 'string') return require('./sources.cjs').permitted(url).href
    } catch {}
    return
  }
}
module.exports = { normalize, advice, related }
