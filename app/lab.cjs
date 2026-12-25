// Portable stdio MCP server. Tools operate on the supplied text only.
// No host shell, file paths, network requests or dynamic code evaluation.
const crypto = require('node:crypto')
const helpers = {
  sha256: [
    'SHA-256 of exact UTF-8 text, no newline added.',
    (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex'),
  ],
  utc: [
    'Convert Unix seconds, Unix milliseconds or ISO 8601 with zone to UTC. Not for the time now: the person wants the local time of this PC, which is already in the chat.',
    (s) => {
      const v = s.trim()
      if (!/^(?:-?\d{1,10}|-?\d{13}|\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d))$/.test(v))
        throw Error('Specify epoch seconds, 13-digit milliseconds or an ISO timestamp with time zone.')
      return new Date(
        v.includes('T') ? v : Number(v) * (v.replace('-', '').length === 13 ? 1 : 1000),
      ).toISOString()
    },
  ],
  json_check: [
    'Validate JSON and report top-level structure without changing values.',
    (s) => {
      const x = JSON.parse(s)
      return x === null
        ? 'null'
        : Array.isArray(x)
          ? 'Array length ' + x.length
          : typeof x === 'object'
            ? { fields: Object.keys(x).slice(0, 80), count: Object.keys(x).length }
            : typeof x
    },
  ],
  jsonl_check: [
    'Count nonempty JSON Lines records and flag malformed line numbers.',
    (s) => {
      let total = 0,
        invalid = 0
      const lines = []
      s.split(/\r?\n/).forEach((line, i) => {
        if (line.trim()) {
          total++
          try {
            JSON.parse(line)
          } catch {
            invalid++
            if (lines.length < 30) lines.push(i + 1)
          }
        }
      })
      return { total, invalid, firstInvalidLines: lines }
    },
  ],
  frequencies: [
    'Count identical nonempty lines and show the 25 most common.',
    (s) => {
      const counts = new Map()
      for (const line of s.split(/\r?\n/)) if (line.trim()) counts.set(line, (counts.get(line) || 0) + 1)
      return { distinct: counts.size, top: [...counts].sort((a, b) => b[1] - a[1]).slice(0, 25) }
    },
  ],
  log_counts: [
    'Count common log signals per line. Heuristic categories may overlap.',
    (s) => {
      const lines = s.split(/\r?\n/).filter((x) => x.trim())
      const count = (r) => lines.filter((l) => r.test(l)).length
      return {
        lines: lines.length,
        accessFailures: count(/failed (login|password|logon|sign-?in)|\b(log-?in|log-?on|sign-?in|authentication) (failed|failure|denied)|invalid user|unauthorized|access denied|\b(401|403|4625)\b/i),
        warnings: count(/\bwarn(ing)?\b/i),
        errors: count(/\b(error|fatal|critical|exception|5\d\d)\b/i),
        logins: count(/accepted (password|publickey)|\b(log-?in|log-?on|sign-?in) (success|succeeded|accepted)|(?<!\b(?:not|be) )\b(signed|logged) (in|on)\b|(?<!(?:cron|sudo|su|systemd-user):session\): )session opened|\b4624\b/i),
        // Models type a part of a file in here and take the zeros for all of it.
        note: 'Only the lines sent here were counted, and only by a few common wordings. A 0 does not prove that there is none. For a file use grep or run_python.',
      }
    },
  ],
  redact: [
    'First-pass log redaction. Inspect output manually before sharing.',
    (s) =>
      s
        .replace(/-----BEGIN ([A-Z ]*PRIVATE KEY)-----[\s\S]*?(?:-----END \1-----|$)/g, '[REMOVED]')
        .replace(/((?:authorization|cookie|set-cookie)\s*:\s*)[^\r\n]+/gi, '$1[REMOVED]')
        .replace(
          /((?:password|passwd|secret|token|api[_-]?key)["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;]+)/gi,
          '$1[REMOVED]',
        )
        .replace(/[\w.+-]{1,128}@[\w.-]{1,128}\.\w+/g, '[EMAIL]')
        .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[IP]'),
  ],
  text_stats: [
    'Count lines, words, Unicode code points and UTF-8 bytes.',
    (s) => ({
      lines: s ? s.split(/\r?\n/).length : 0,
      words: s.match(/\S+/g)?.length || 0,
      characters: [...s].length,
      bytes: Buffer.byteLength(s),
    }),
  ],
}
function execute(name, text) {
  if (!Object.hasOwn(helpers, name) || typeof text !== 'string' || text.length > 64000)
    throw Error('Select a listed text tool and supply up to 64,000 characters.')
  const r = helpers[name][1](text)
  const out = typeof r === 'string' ? r : JSON.stringify(r)
  return out.length <= 4800 ? out : out.slice(0, 4700) + '\n[Truncated. Use a smaller input.]'
}
function handle(method, params) {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: params.protocolVersion,
        serverInfo: { name: 'FinalCommand Lab', version: '1.0.0' },
        capabilities: { tools: { listChanged: false } },
      }
    case 'ping':
      return {}
    case 'tools/list':
      return {
        tools: Object.entries(helpers).map(([name, [description]]) => ({
          name,
          description,
          inputSchema: {
            type: 'object',
            properties: { text: { type: 'string' } },
            required: ['text'],
            additionalProperties: false,
          },
          annotations: { readOnlyHint: true, openWorldHint: false },
        })),
      }
    case 'tools/call':
      try {
        return { content: [{ type: 'text', text: execute(params.name, params.arguments?.text) }] }
      } catch (e) {
        return { isError: true, content: [{ type: 'text', text: e.message.slice(0, 200) }] }
      }
    default:
      throw Error('Unsupported method.')
  }
}
if (require.main === module) {
  require('node:readline')
    .createInterface({ input: process.stdin, crlfDelay: Infinity })
    .on('line', (line) => {
      let r
      try {
        r = JSON.parse(line)
      } catch {
        return
      }
      if (r?.id === undefined) return
      const reply = { jsonrpc: '2.0', id: r.id }
      try {
        reply.result = handle(r.method, r.params)
      } catch {
        reply.error = { code: -32601, message: 'Unsupported request' }
      }
      process.stdout.write(JSON.stringify(reply) + '\n')
    })
}
module.exports = { execute, helpers, handle }
