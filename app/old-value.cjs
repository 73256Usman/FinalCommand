'use strict'
// A value that was worked out from a file before that file was changed. Adding a row after
// the sum was printed makes the sum wrong, so the same calculation runs again on the file as it is now.
const path = require('node:path')
const CALC = new Set(['run_python', 'pwsh', 'bash', 'inspect_table', 'data_profile'])
const PAST = /\b(?:before|previous\w*|earlier|original\w*|old|was|were|used to|from|instead of|up from|down from|rather than|not)\b/i
const parse = (s) => { try { return JSON.parse(s || '{}') } catch { return {} } }
// 1,200.50 and 1200.5 are one value. Single digits say too little to compare.
const numbers = (s) => new Set([...String(s).matchAll(/(?<![\w.]|\d,)-?\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\w])|(?<![\w.-]|\d,)-?\d+(?:\.\d+)?(?![\w])/g)].map((m) => String(+m[0].replace(/,/g, ''))).filter((n) => n.replace(/\D/g, '').length > 1))
const printed = (s) => { const v = parse(s); return typeof v.stdout === 'string' ? v.stdout : String(s).replace(/"(?:durationMs|exitCode)":\s*-?\d+/g, '') }
const mentions = (args, base) => new RegExp('(?:^|[^\\w.-])' + base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w-])', 'i').test(args.replace(/\\\\/g, '/').replace(/\\[nt"]/g, ' '))
function edited(step) {
  if (step.name === 'write' || step.name === 'edit') return [parse(step.args).file_path].filter((x) => typeof x === 'string')
  const list = /"fileChanges":\s*(\[(?:"(?:[^"\\]|\\.)*",?\s*)*\])/.exec(step.said)?.[1]
  const files = parse(list)
  return Array.isArray(files) ? files.filter((x) => /^(?:created|changed|moved|updated)/i.test(x)) : []
}
// The answer, the steps of this request in order ({name, args, said, ok}), and the request itself.
function find(said, steps, ask) {
  const good = steps.filter((s) => s.ok), changes = good.map((s) => edited(s).join('\n'))
  for (const [i, step] of good.entries()) {
    if (!CALC.has(step.name) || changes[i]) continue
    // Only a file that this step names and that a later step changed.
    const names = [...new Set([...step.args.matchAll(/[\w .()&-]*[\w)]\.[a-z][a-z0-9]{0,5}\b/gi)].map((m) => m[0].replace(/^.*\\[nt]/, '').trim()))]
    const file = names.find((n) => changes.slice(i + 1).some((c) => c && mentions(c, path.basename(n)) && mentions(step.args, path.basename(n))))
    if (!file) continue
    const old = numbers(printed(step.said)), known = new Set([...numbers(ask), ...good.flatMap((s, k) => (k === i ? [] : k > i || !CALC.has(s.name) ? [...numbers(printed(s.said)), ...numbers(s.args.replace(/\\[nrt]/g, ' '))] : []))])
    for (const sentence of String(said).split(/(?<=[.!?])\s+|\n/)) {
      if (PAST.test(sentence)) continue
      const value = [...numbers(sentence)].find((n) => old.has(n) && !known.has(n))
      if (value) return { value, file: path.basename(file), step }
    }
  }
  return null
}
// Only a script that looks and calculates runs again by itself. Everything else is left to the model.
function again(found, folder) {
  const args = parse(found.step.args)
  if (found.step.name !== 'run_python' || typeof args.code !== 'string' || !require('./harmless.cjs').script(args, folder)) return null
  const code = `# ${found.file} was changed after this ran, so it is worked out again. Only this result counts.\n` + args.code
  return { choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [{ id: 'call_' + require('node:crypto').randomUUID().replaceAll('-', ''), type: 'function', function: { name: 'run_python', arguments: JSON.stringify({ ...args, code }) } }] } }] }
}
module.exports = { find, again, numbers }
