'use strict'
// "print(top(3))  # ['a', 'b']": the script says itself what has to come out. A small model rarely compares it with
// what did come out, so the app does. Only lines that surely belong together count.
const NEAR = /^(?:(?:expected?|expects|expecting|should (?:be|print|give|return)|must be|result|output|prints|gives|returns)\b:?|->|→|=>|==?)\s*/i
// The value at the start of a comment: a number, a text, a list, True. Words are no value.
function value(comment) {
  const v = first(comment)
  if (v) return v
  // "10 / 3, so -> [4, 3, 3]": what comes out stands behind the last arrow.
  const at = /^.*(?:->|→|=>)(.+)$/.exec(comment)
  return at ? first(at[1]) : ''
}
function first(comment) {
  let s = comment.trim()
  for (let i = 0; i < 2; i++) s = s.replace(NEAR, '')
  if (/^[[(]/.test(s)) {
    let deep = 0, quote = ''
    for (let i = 0; i < s.length; i++) {
      const c = s[i]
      if (quote) { if (c === '\\') i++; else if (c === quote) quote = '' }
      else if (c === '"' || c === "'") quote = c
      else if ('[({'.includes(c)) deep++
      else if ('])}'.includes(c) && !--deep) { const v = s.slice(0, i + 1); return /^\s*[*+/%[]/.test(s.slice(i + 1)) || /^\((?!.*,)|\.\.\.|…/.test(v) || (/^\[/.test(v) ? !/^\[(?:\s*\]|\s*[-\d'"[({TFN])/.test(v) : !/^\((?:\s*\)|\s*[-\d'"[({TFN])/.test(v)) ? '' : v }
    }
    return ''
  }
  const text = /^(['"])((?:(?!\1).)*)\1(?=\s*(?:$|[,;(.-]))/.exec(s)
  if (text) return { text: text[2] }
  return /^(?:-?\d+(?:\.\d+)?(?=\s*(?:$|[;(]|- |because|since))|(?:True|False|None)(?=\s*(?:$|[,;(]|- |because|since)))/.exec(s)?.[0] || ''
}
// Two ways to write the same list: spaces and the kind of quotes do not matter.
const bare = (s) => s.replace(/"/g, "'").replace(/\s+/g, '')
function same(want, got) {
  if (want.text !== undefined) return want.text === got || want.text.trim() === got.trim()
  if (/^-?\d/.test(want)) {
    if (!/^-?\d+(?:\.\d+)?(?:e[-+]?\d+)?$/i.test(got.trim())) return false
    const digits = (/\.(\d+)/.exec(want)?.[1] || '').length
    return Math.abs(Number(want) - Number(got)) <= (digits ? 0.5000001 * 10 ** -digits : 0)
  }
  return bare(want) === bare(got) || (/\d\.\d/.test(want) && /\d\.\d{3}/.test(got))
}
// Each print of a script with the line it made. Empty when it is not sure which line belongs to which print.
function pairs(code, stdout) {
  const lines = String(code || '').split(/\r?\n/), out = String(stdout || '').replace(/\r/g, '').split('\n')
  if (out.at(-1) === '') out.pop()
  if (/"""|'''/.test(code) || lines.some((l) => /\bprint\s*\(/.test(l) && !/^(?:print\s*\(|\s*#)/.test(l))) return []
  const prints = lines.filter((l) => /^print\s*\(/.test(l))
  // Each print has to be one whole line that makes one line. After an error only the first ones ran.
  if (!prints.length || out.length > prints.length || prints.some((l) => /\\n|\bend\s*=|\bsep\s*=|^print\s*\(\s*\*/.test(l) || !/\)\s*(?:;\s*)?(?:#.*)?$/.test(l))) return []
  return out.map((got, i) => ({ line: prints[i], got }))
}
// Every place where the result is another one than the script itself expects.
function differs(code, stdout) {
  const found = []
  for (const { line, got } of pairs(code, stdout)) {
    const m = /^print\s*\((.*)\)\s*#\s*(.+)$/.exec(line), want = m && value(m[2])
    if (want && !same(want, got)) found.push({ call: m[1].trim(), want: want.text ?? want, got })
  }
  return found
}
// The answer says "split(10, 3) → [3.34, 3.33, 3.33]", and the last run of exactly that call printed something else.
function claims(said, messages) {
  const real = new Map(), codes = new Map()
  for (const m of messages) {
    for (const c of m.tool_calls || []) if (c.function?.name === 'run_python') try { codes.set(c.id, JSON.parse(c.function.arguments).code) } catch {}
    if (m.role !== 'tool' || !codes.has(m.tool_call_id)) continue
    let out = ''
    try { out = JSON.parse(String(typeof m.content === 'string' ? m.content : m.content?.[0]?.text).split('\n')[0]).stdout } catch {}
    for (const { line, got } of pairs(codes.get(m.tool_call_id), out)) {
      const call = /^print\s*\((.*)\)\s*(?:#.*)?$/.exec(line)?.[1]
      if (call) real.set(bare(call), got)
    }
  }
  const found = []
  if (real.size)
    for (const m of String(said || '').replace(/[`*]+/g, '').matchAll(/([A-Za-z_][\w.]*\((?:[^()\n]|\([^()\n]*\))*\))\s*(?:→|->|=>|==|returns|gives|gave|prints|printed)\s*([^\n]+)/g)) {
      // The next example on the same line is one of its own.
      const got = real.get(bare(m[1])), want = got !== undefined && first(m[2].split(/[,;]\s*(?:and )?(?=[A-Za-z_][\w.]*\()/)[0])
      if (want && !same(want, got)) found.push({ call: m[1], want: want.text ?? want, got })
    }
  return found
}
function note(code, stdout) {
  const all = differs(code, stdout)
  return !all.length ? '' : `\nNot as expected: ${all.slice(0, 5).map((x) => `${x.call.slice(0, 160)} gave ${x.got.slice(0, 160) || 'an empty text'}, and your script says it has to be ${x.want.slice(0, 160)}`).join('; ')}${all.length > 5 ? `; and ${all.length - 5} more` : ''}. Go back to the request to see which of the two is right, also in its form and unit. If the code is wrong, correct it and run the same script again. If only your comment was wrong, say why in one sentence and change no file for it, the comment stands only in your script. Do not say that it works before that.`
}
module.exports = { claims, differs, note, value }
