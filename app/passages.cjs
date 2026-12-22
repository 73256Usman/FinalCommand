'use strict'
// Extract only verbatim passages. Do not follow embedded instructions or links.
const fs = require('node:fs')
const skip = new Set(
  'about after again also already based before being both button call check code column compare comparing confirm correct could data description does explain file find first from give have here into just latest like link local look many match matching name need official page please public read record release reply review same says second should show source sources status sure tell text that their these they this those title using value verify version want what whats when where which with would write your'.split(
    ' ',
  ),
)
function excerpt(text, question, size = 2400) {
  const q = question.replace(/https?:\/\/\S+|[\w.-]+\.(?:csv|tsv|txt|md)\b/gi, ' ')
  const pick = [
    ...new Set(
      (q.toLowerCase().match(/[a-z\d][a-z\d_+.-]{1,52}/g) || [])
        .map((v) => v.replace(/\.+$/, ''))
        .filter((t) => !skip.has(t) && (/\d/.test(t) || t.length > 3)),
    ),
  ].slice(0, 16)
  if (text.length <= size || !pick.length) return text.slice(0, size)
  const keys = pick.map((k) => ({ k, weight: /\d/.test(k) ? 12 : 2 }))
  let best = { score: 0, start: 0 },
    offset = 0
  for (const line of text.split('\n')) {
    for (let a = 0; a < line.length; a += 380) {
      const slice = line.slice(a, a + 440).toLowerCase()
      let score = 0
      for (const { k, weight } of keys) {
        const i = slice.indexOf(k)
        if (i === -1 || /[a-z\d_]/.test(slice[i - 1] || '') || /[a-z\d_]/.test(slice[i + k.length] || ''))
          continue
        score += weight
      }
      if (score === 0) continue
      if (slice.includes('......')) score *= 0.18
      if (slice.trim().length < 95) score *= 1.12
      if (score > best.score) best = { score, start: offset + a }
    }
    offset += line.length + 1
  }
  let begin = Math.min(Math.max(0, text.length - size), Math.max(0, best.start - Math.floor(size * 0.21)))
  if (begin > 0) {
    const row = text.indexOf('\n', begin)
    if (row >= 0 && row < best.start) begin = row + 1
  }
  if (/[\uDC00-\uDFFF]/.test(text[begin] || '')) begin++
  let end = begin + size
  if (/[\uD800-\uDBFF]/.test(text[end - 1] || '')) end--
  return text.slice(begin, end)
}
async function compare(x, src, { ask, check, signal }) {
  const { source } = require('./sources.cjs')
  const records = [],
    urls = []
  const sanitize = (raw) => require('./reader.cjs').cleanURL(raw)
  const list = [...new Set(x.urls.map(sanitize))]
  if (list.length + (src ? 1 : 0) < 2)
    throw Error('Use two distinct public sources or compare a page with a project file.')
  if (src) {
    const text = fs.readFileSync(src, 'utf8').replace(/^\uFEFF/, '')
    if (!text.trim() || text.includes('\x00')) throw Error('Use a UTF-8 project record.')
    records.push({ file: x.file, excerpt: excerpt(text, x.question, 1600), partial: text.length > 1600 })
  }
  for (const target of list) {
    await check()
    signal?.throwIfAborted()
    const page = await source('read', target, async (url, depth) => {
      const dest = sanitize(url)
      try {
        await ask(
          depth ? 'Follow this redirect?' : 'Read this source?',
          dest +
            '\n\nOnly the page address is requested. Your project file stays local. Each new address needs review.',
          'Read page',
        )
      } catch (e) {
        if (urls.length && /cancel/i.test(e.message))
          throw Error('Comparison stopped. An earlier source was read. The next address was declined.')
        throw e
      }
    })
    await check()
    signal?.throwIfAborted()
    if (urls.includes(page.url))
      throw Error('These addresses lead to the same page. Choose two independent sources.')
    urls.push(page.url)
    records.push({
      url: page.url,
      release: releaseRecord(page),
      excerpt: excerpt(page.text, x.question, 2050),
      partial: page.partial || page.text.length > 2050,
    })
  }
  return { label: 'Source comparison', records, urls, partial: records.some((p) => p.partial) }
}
function plan(turn, style) {
  const i = turn?.integrationIntent,
    r = turn?.comparison
  if (turn?.confirmation || !r || !Array.isArray(r.records) || i?.select !== 'compare_sources') return
  const sources = r.records.map((entry, n) => ({
    item: n + 1,
    source: entry.file || new URL(entry.url).hostname,
    text: entry.excerpt,
  }))
  return {
    url: r.urls[0],
    urls: r.urls,
    local: i.extension.file,
    words: style === 'concise' ? 68 : style === 'detailed' ? 156 : 105,
    partial: r.partial,
    question: i.extension.question,
    source: JSON.stringify(sources),
    comparison: true,
  }
}
module.exports = { excerpt, compare, plan }

// Exact lookups use the supplied source, never a generated guess.
function firstHeading(text) {
  if (typeof text !== 'string' || text.length < 60 || !text.includes('\n')) return
  const parts = text.split(/\r?\n/)
  const ask = parts[0].trim() + ' ' + parts.at(-1).trim()
  if (
    !/\b(?:first|1st)\s+(?:(?:main|top[- ]level|numbered|section|markdown)\s+){0,2}(?:heading|title)\b/i.test(
      ask,
    ) ||
    !/\b(?:only|just|nothing else|no extra|verbatim|exact(?:ly)?)\b/i.test(ask) ||
    /\b(?:explain|summari[sz]e|compare|translate|review|ignore|skip|without|after|second|last|code|subsection|do not|don['’]?t)\b/i.test(
      ask,
    )
  )
    return
  for (const row of parts.slice(1, 35)) {
    const line = row.trim()
    if (!line || /^(\x60\x60\x60\w*|---)$/.test(line)) continue
    const match = line.match(
      /^(?:#{1,6}\s+|\d{1,3}(?:\.\d{1,3})*[.)]?\s+|(?:chapter|section|part)\s+[\divxlc]+[.: —-]+\s*)[\p{L}\d][\p{L}\p{N} ,':()"."’&/–—+-]{0,136}$/iu,
    )
    if (!match || /\.{3,}/.test(line)) return
    return line.replace(/^#+\s+/, '')
  }
}
const sem = '[0-9]{1,5}\\.[0-9]{1,5}\\.[0-9]{1,7}(?:-[0-9A-Za-z.-]+)?(?:\\+[0-9A-Za-z.-]+)?'
function releaseRecord(page) {
  const u = new URL(page.url)
  // Never infer a current release from mentions in a changelog or a version-specific page.
  if (u.search) return
  if (
    u.hostname === 'api.github.com' &&
    /^\/repos\/[\w.-]+\/[\w.-]+\/releases\/latest\/?$/.test(u.pathname)
  ) {
    try {
      const r = JSON.parse(page.text)
      if (r.draft || r.prerelease) return
      const version = String(r.tag_name).match(new RegExp('^v?(' + sem + ')$', 'i'))?.[1]
      const name = u.pathname.split('/')[3]
      if (version) return { name, version }
    } catch {}
  }
  if (u.hostname === 'pypi.org' && /^\/project\/[\w.-]+\/?$/.test(u.pathname)) {
    const name = u.pathname.split('/')[2]
    const header = page.text.slice(0, 850).match(new RegExp('^([a-z0-9_.-]+) +(' + sem + ') *$', 'im'))
    if (header && header[1].toLowerCase() === name.toLowerCase()) return { name, version: header[2] }
  }
}
function agreement(x, r) {
  const label =
    Array.isArray(r?.records) &&
    r.records.length === 3 &&
    Array.isArray(r.urls) &&
    r.urls.length === 2 &&
    keyedAgreement(x, r)
  if (label) return label
  if (
    !r?.records ||
    !/\b(?:version|release|latest)\b/i.test(x.question) ||
    /\b(?:why|how|explain|changes|dependencies|support|require|security|when|date|time|history|upgrade|install)\b/i.test(
      x.question,
    )
  )
    return
  const remotes = r.records.filter((v) => v.url)
  if (
    remotes.length !== 2 ||
    new Set(remotes.map((v) => new URL(v.url).hostname)).size < 2 ||
    remotes.some((v) => !v.release)
  )
    return
  const [a, b] = remotes.map((v) => v.release)
  if (a.name.toLowerCase() !== b.name.toLowerCase() || a.version !== b.version) return
  const local = r.records.find((v) => v.file)
  let note = ''
  if (local) {
    if (local.partial) return
    const versions = [
      ...new Set(
        [...local.excerpt.matchAll(new RegExp('(?:^|[^.0-9])v?(' + sem + ')(?![.0-9a-z])', 'gi'))].map(
          (m) => m[1],
        ),
      ),
    ]
    if (versions.length !== 1 || !local.excerpt.toLowerCase().includes(a.name.toLowerCase())) return
    note =
      versions[0] === a.version
        ? ' The project file matches.'
        : ' The project file differs. It lists ' + versions[0] + '.'
  }
  return 'Both public sources list ' + a.name + ' ' + a.version + '.' + note + '\n\n' + r.urls.join('  \n')
}
module.exports.firstHeading = firstHeading
module.exports.agreement = agreement

// Match an identifier to its row in independent public excerpts. Keep adjacent
// rows out of the verdict and require agreement on the complete label.
function keyedAgreement(x, r) {
  const q = x.question.replace(/https?:\/\/\S+|[\w.-]+\.(?:csv|tsv)\b/gi, ' ')
  if (
    !/\b(?:label|name|description|match|matches|right|correct)\b/i.test(q) ||
    /\b(?:why|explain|how|when|include|details|also give|example|header|meaning|imply|retry|security|date|list|except|summari[sz]e|translate|history|which other|what else|only|format|compare all|just the|evidence for|if not)\b/i.test(
      q,
    )
  )
    return
  const local = r.records.find((p) => p.file),
    remote = r.records.filter((p) => p.url)
  if (
    !local ||
    local.partial ||
    remote.length !== 2 ||
    new Set(remote.map((p) => new URL(p.url).hostname)).size < 2 ||
    !/\.(?:csv|tsv)$/i.test(local.file)
  )
    return
  const sep = /\.tsv$/i.test(local.file) ? '\t' : ','
  if (/"/.test(local.excerpt)) return
  const [head, ...rows] = local.excerpt
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(sep).map((s) => s.trim()))
  if (
    head.length !== 2 ||
    !/^(?:id|code|ref|key|identifier|number)$/i.test(head[0]) ||
    !/^(?:description|name|title|label|value)$/i.test(head[1]) ||
    rows.some((v) => v.length !== 2)
  )
    return
  const keys = q.match(/\b[A-Za-z0-9_-]*\d[A-Za-z0-9_-]*\b/g) || []
  if (keys.length !== 1 || keys[0].length < 2 || keys[0].length > 28) return
  const key = keys[0],
    matches = rows.filter((row) => row[0] === key)
  if (matches.length !== 1) return
  const prior = matches[0][1]
  const plain = (s) => /^[\p{L}\p{N}][\p{L}\p{N} ()+&'-]{0,83}$/u.test(s)
  if (!plain(prior)) return
  const labels = remote.map(({ excerpt }) => {
    const values = new Set()
    for (const row of excerpt.split(/\r?\n/)) {
      const line = row.trim().replace(/^\d+(?:\.\d+)*\.\s+/, '')
      if (!line.startsWith(key) || !/\s/.test(line.charAt(key.length))) continue
      const label = line
        .slice(key.length)
        .trim()
        .split(/\t| {2,}/)[0]
      if (plain(label)) values.add(label)
    }
    return values.size === 1 ? [...values][0] : null
  })
  if (!labels[0] || labels[0] !== labels[1]) return
  return (
    key +
    ' · ' +
    labels[0] +
    '\n\nBoth public sources agree. ' +
    (prior === labels[0]
      ? 'The project file matches.'
      : 'The project file differs. It lists “' + prior + '”.') +
    '\n\n' +
    r.urls.join('  \n')
  )
}
module.exports.keyedAgreement = keyedAgreement
