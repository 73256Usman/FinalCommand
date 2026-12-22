'use strict'
// Local, explicitly requested analysis of one project file. Never accept a model-supplied path.
const path = require('node:path')
const specs = [
  [
    'log_profile',
    'Profile JSON Lines',
    'Scan a named JSONL or NDJSON log offline. Show field counts, outliers and source lines.',
    'jsonl|ndjson',
    128,
  ],
  [
    'data_profile',
    'DuckDB · Table profile',
    'Count rows and review missing values and numeric ranges in a named CSV or TSV.',
    'csv|tsv',
    24,
  ],
  [
    'capture_summary',
    'Packet capture summary',
    'Summarize timing and size in a saved PCAP or PCAPNG. No live traffic or packet contents.',
    'pcap|pcapng',
    48,
  ],
  [
    'file_identity',
    'Windows file identity',
    'Read Windows executable metadata and SHA-256. The file stays offline and is never run.',
    'exe|dll',
    32,
  ],
  [
    'test_coverage',
    'Coverage.py · Test results',
    'Read a Python coverage JSON report and show missing lines.',
    'json',
    8,
  ],
  [
    'inventory_summary',
    'jq · Software inventory',
    'Summarize a named CycloneDX, SPDX, Syft JSON or npm lockfile.',
    'json',
    12,
  ],
  [
    'reference_search',
    'SQLite · Search a reference',
    'Find a quoted phrase with line numbers in a local text or Markdown reference.',
    'txt|md',
    4,
  ],
]
const names = specs.map((r) => r[0])
const descriptions = Object.fromEntries(specs.map(([key, , desc]) => [key, desc]))
const extensions = Object.fromEntries(
  specs.map(([key, , , ext]) => [key, new RegExp('\\.(?:' + ext + ')$', 'i')]),
)
const limits = Object.fromEntries(specs.map(([key, , , , max]) => [key, max]))
function parse(text) {
  if (
    typeof text !== 'string' ||
    text.length > 320 ||
    /[\x00-\x1f]|https?:|[;&|<>]|\b(?:dont|don.t|no|stop|without|instead|except|avoid|cant|can.t|never|not|if|unless|refuse|what if|maybe later|later|before|after|then|also|and|write|edit|create|modify|install|change|make|save|export|send|delete|remove|upload|run|execute|launch|open|simulate|pretend|explain how|how to|how would|how can i|how do i|instructions?)\b/i.test(
      text.replace(/\bwhere [a-zA-Z][\w.-]{0,46}=[\w.+@:/-]{1,90}$/i, ''),
    )
  )
    return
  const s = text
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.!?]+$/, '')
  const files = Array.from(
    s.matchAll(/(?:^|\s)(?:"([\p{L}\p{N}_. /\\-]+)"|([\p{L}\p{N}_.\/\\-]+))(?=\s|$)/gu),
    (m) => m[1] || m[2],
  ).filter((f) => /\.[A-Za-z0-9]{1,12}$/.test(f))
  if (files.length !== 1) return
  const file = files[0]
  if (
    !/^[\p{L}\p{N}_][\p{L}\p{N}_. /\\-]{0,145}$/u.test(file) ||
    /(?:^|[\\/])\.|(?:passw|credential|cookie|secret|private|token|keychain|vault)/i.test(file)
  )
    return
  const request = s.replace(file, ' ').toLowerCase()
  const act =
    /\b(?:profile|analyse|analyze|check|inspect|review|scan|summari[zs]e|summary|count|read|show|look at|how many|tell me|lmk|find|search|what.s in|gaps?|missing|stats|metadata|totals?)\b/i
  if (!act.test(request)) return
  const pick = (name, extra = {}) => (extensions[name].test(file) ? { name, file, ...extra } : undefined)
  if (extensions.log_profile.test(file)) {
    if (
      /\b(?:investigate|incident|detector|correlate|reconstruct|timeline|compare|python|shell|commands?|script)\b/.test(
        request,
      )
    )
      return
    const where = s.match(/\bwhere ([a-zA-Z][\w.-]{0,46})=([\w.+@:/-]{1,90})$/i)
    const top = s.match(/\btop ([a-zA-Z][\w.-]{0,46})$/i)
    if ((/\bwhere\b/i.test(request) && !where) || (/\btop\b/i.test(request) && !top)) return
    return pick('log_profile', where ? { where: where[1] + '=' + where[2] } : top ? { top: top[1] } : {})
  }
  if (
    /\b(?:duckdb|table profile|profile|missing values|nulls?)\b/.test(request) &&
    extensions.data_profile.test(file)
  )
    return pick('data_profile')
  if (extensions.capture_summary.test(file)) return pick('capture_summary')
  if (
    extensions.file_identity.test(file) &&
    /\b(?:identity|headers?|metadata|file info|file type|architecture|version|checksum|sha-?256|pefile)\b/.test(
      request,
    )
  )
    return pick('file_identity')
  if (extensions.test_coverage.test(file) && /\bcoverage\b/i.test(s)) return pick('test_coverage')
  if (extensions.inventory_summary.test(file) && /\b(?:sbom|spdx|cyclonedx|syft|inventory|jq)\b/i.test(s))
    return pick('inventory_summary')
  const query = s.match(/\b(?:search|find|look up)(?: for)? "([\p{L}\p{N}_ .+-]{2,80})" (?:in|inside) /iu)
  if (query && query[1] !== file && extensions.reference_search.test(file))
    return pick('reference_search', { query: query[1] })
}
async function examine(x, folder, { check, ask, signal }) {
  const bridge = require('./pro-bridge.cjs')
  const math = require('./quantitative.cjs')
  const label = math.labels[x.name] || specs.find((s) => s[0] === x.name)?.[1]
  if (!label || !folder) throw Error('Choose a project and a supported file.')
  const desk = require('./desk-tools.cjs')
  const original = desk.localPath(folder, x.file, x.name)
  await ask(
    'Analyze this project file?',
    x.file + '\n' + label + '\n\nOnly this file will be read. Selected results will appear in this chat.',
    'Analyze',
  )
  await check()
  if (desk.localPath(folder, x.file, x.name) !== original)
    throw Error('The selected file changed. Choose it again.')
  return bridge.scratch(async (dir) => {
    const { location, record } = await require('./evidence.cjs').boundedCopy(
      dir,
      original,
      x.file,
      (limits[x.name] || math.limits[x.name]) * 1024 * 1024,
    )
    await check()
    const req = { ...x, snapshot: path.relative(dir, location) }
    const out = await bridge.local(
      dir,
      path.resolve(__dirname, '../runtime/python/python.exe'),
      ['-I', '-B', '-m', math.labels[x.name] ? 'fc_science' : 'fc_lab'],
      { signal, timeout: 85000, input: JSON.stringify(req) },
    )
    await check()
    if (out.error && math.labels[x.name]) throw Error(out.error)
    if (out.error || !Array.isArray(out.lines))
      throw Error('The selected file could not be verified. Check its format and contents.')
    const unchanged =
      desk.localPath(folder, x.file, x.name) === original &&
      (await require('./evidence.cjs').sameFile(original, record))
    if (!unchanged) throw Error('The source changed during review. Run the check again.')
    const result = out.lines.join('\n').replace(/[\x00-\x09\x0b-\x1f\u202a-\u202e\u2066-\u2069]/g, ' ')
    return {
      label,
      evidence:
        record.file +
        '\n' +
        (x.name === 'file_identity' ? 'SHA-256 · ' + record.sha256 + '\n' : '') +
        result.slice(0, 6500),
      partial: result.length > 6500,
      source: record,
      observed: new Date().toISOString(),
    }
  })
}
module.exports = { names, descriptions, extensions, limits, parse, examine }
