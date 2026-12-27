'use strict'
// A page whose script has one bracket too few opens and stays empty: no numbers, no chart, no slider that does anything. The model wrote it in one
// go and told the person that it is done. The same reader that a browser uses says where the script ends, without running a line of it.
const vm = require('node:vm')
const lineOf = (text, at) => { let n = 1; for (let i = text.indexOf('\n'); i >= 0 && i < at; i = text.indexOf('\n', i + 1)) n++; return n }
const short = (s, n = 110) => { const t = s.trim(); return t.length > n ? '...' + t.slice(-n) : t }
const PAIR = { ')': '(', ']': '[', '}': '{' }, END = { '(': ')', '[': ']', '{': '}' }
// A page that a program still fills in, and no finished one.
const TEMPLATE = /\{%|<%|%\(\w+\)[sd]|\{\{[-\s]*[\w.|()'"\[\] ]+\}\}/
// The scripts that stand in the page itself. Data and other languages are none.
function scripts(html) {
  const out = []
  for (const m of html.replace(/<!--[^]*?-->/g, (s) => s.replace(/[^\n]/g, ' ')).matchAll(/<script\b([^>]*)>([^]*?)<\/script\s*>/gi)) {
    const type = /\btype\s*=\s*["']?([^"'\s>]*)/i.exec(m[1])?.[1].toLowerCase() || ''
    if (/\blanguage\s*=\s*["']?(?!java|ecma)/i.test(m[1])) continue
    if (/\bsrc\s*=/i.test(m[1])) out.push({ src: /\bsrc\s*=\s*["']?([^"'\s>]*)/i.exec(m[1])[1], code: '', line: 0 })
    else if (!type || /^(?:text|application)\/(?:java|ecma)script$|^module$/.test(type)) out.push({ code: m[2], module: type === 'module', line: lineOf(html, m.index + m[0].indexOf('>') + 1) })
  }
  return out
}
// The first closing bracket that does not fit, or the one that is never closed. Strings, comments and patterns are stepped over.
function bracket(code) {
  const open = [], line = (i) => lineOf(code, i)
  let last = ''
  for (let i = 0; i < code.length; i++) {
    const ch = code[i], two = code.slice(i, i + 2)
    if (two === '//') { i = code.indexOf('\n', i); if (i < 0) break; continue }
    if (two === '/*') { i = code.indexOf('*/', i); if (i < 0) break; i++; continue }
    if (ch === '"' || ch === "'") { for (i++; i < code.length && code[i] !== ch && code[i] !== '\n'; i++) if (code[i] === '\\') i++; last = 'x'; continue }
    if (ch === '`' || (ch === '}' && open.at(-1)?.ch === '${')) {
      if (ch === '}') open.pop()
      for (i++; i < code.length && code[i] !== '`'; i++) { if (code[i] === '\\') i++; else if (code[i] === '$' && code[i + 1] === '{') break }
      if (code[i] === '$') { open.push({ ch: '${', at: i }); i++; last = '{' } else last = 'x'
      continue
    }
    if (ch === '/' && /^[(,=:[!&|?{};+\-*%<>~^]?$/.test(last)) { let set = false; for (i++; i < code.length && code[i] !== '\n' && (set || code[i] !== '/'); i++) { if (code[i] === '\\') i++; else if (code[i] === '[') set = true; else if (code[i] === ']') set = false } last = 'x'; continue }
    if (END[ch]) open.push({ ch, at: i })
    if (PAIR[ch]) {
      const was = open.pop()
      if (!was) return { line: line(i), said: `the "${ch}" there closes nothing` }
      if (was.ch !== PAIR[ch]) return { line: line(i), said: `the "${ch}" there comes while the "${was.ch}" of line ${'\0' + line(was.at) + '\0'} is still open (${short(code.split('\n')[line(was.at) - 1], 70)}), so a "${END[was.ch] || '}'}" is missing before it` }
    }
    if (!/\s/.test(ch)) last = /[\w$)\]]/.test(ch) ? 'x' : ch
  }
  const was = open.at(-1)
  return was ? { line: line(was.at), said: `the "${was.ch}" of line ${'\0' + line(was.at) + '\0'} is never closed (${short(code.split('\n')[line(was.at) - 1], 70)})` } : null
}
// What an import or export means only a module knows. Everything else in it reads like a function that may wait.
const plain = (code) => code.replace(/^[ \t]*import\b(?!\s*[(.])[^;\n{]*(?:\{[^}]*\}[^;\n]*)?;?/gm, (s) => s.replace(/[^\n]/g, ' ')).replace(/^([ \t]*)export\s+default\b/gm, '$1void  ').replace(/^([ \t]*)export\s+(?=(?:async|function|class|const|let|var)\b)/gm, '$1')
function broken({ code, module, line }) {
  // The first line stays where it is, so that the numbers of the lines are those of the file.
  try { new vm.Script(module ? `(async()=>{${plain(code)}\n})` : code, { filename: 'page', lineOffset: line - 1 }); return '' } catch (e) {
    if (e?.name !== 'SyntaxError') return ''
    const at = Number(/^page:(\d+)/.exec(e.stack)?.[1]) || line, text = code.split('\n')[at - line] || '', b = bracket(code)
    const hint = b ? `: ${b.line + line - 1 === at ? '' : `line ${b.line + line - 1}, `}${b.said.replace(/\0(\d+)\0/g, (_, n) => +n + line - 1)}` : ''
    return `has a script that no browser can read, so nothing on the page works and no number shows: ${e.message} in line ${at}${text.trim() ? ` (${short(text)})` : ''}${hint}`
  }
}
const bare = (code) => code.replace(/\/\*[^]*?\*\/|(?<![:"'`\\])\/\/[^\n]*/g, '')
// Names of elements that the script asks for and the page does not have. The first one stops the script.
function missing(html, code) {
  // Built while the page runs: then nobody can know the names from here.
  if (/\bid\s*=\s*\\?["']?\s*(?:\$\{|["']\s*\+)|\bid\s*=\s*\\?["'][\w-]*(?:\$\{|["'`]\s*\+)|\.id\s*=\s*(?!["'][\w-]+["']\s*(?:[;\n}]|$))|setAttribute\(\s*["']id["']\s*,\s*(?!["'][\w-]+["']\s*\))/m.test(html)) return []
  const helpers = [...code.matchAll(/(?:const|let|var)\s+([\w$]+)\s*=\s*(?:\(\s*([\w$]+)\s*\)|([\w$]+))\s*=>\s*document\.(?:getElementById\(\s*([\w$]+)\s*\)|querySelector\(\s*(?:["']#["']\s*\+\s*([\w$]+)|`#\$\{([\w$]+)\}`)\s*\))|function\s+([\w$]+)\s*\(\s*([\w$]+)\s*\)\s*\{\s*return\s+document\.getElementById\(\s*\8\s*\)/g)].filter((m) => m[7] || (m[2] || m[3]) === (m[4] || m[5] || m[6])).map((m) => (m[1] || m[7]).replace(/\$/g, '\\$'))
  const call = String.raw`(?:document\.getElementById\(\s*|document\.querySelector\(\s*(?=["'\x60]#)${helpers.length ? String.raw`|(?<![\w$.])(?:${helpers.join('|')})\(\s*` : ''})(?<q>["'\x60])#?([A-Za-z][\w-]*)\k<q>\s*\)`
  const has = (id) => new RegExp(String.raw`\bid\s*[=:]\s*\\?["'\x60]?\s*${id}(?![\w-])|["']id["']\s*,\s*["']${id}["']`).test(html), out = new Set()
  for (const m of code.matchAll(new RegExp(call + String.raw`\s*\.(?!\?)`, 'g'))) if (!has(m[2])) out.add(m[2])
  for (const m of code.matchAll(new RegExp(String.raw`(?:const|let|var)\s+([\w$]+)\s*=\s*` + call + String.raw`\s*(?:[;,\n]|$)`, 'g'))) {
    const n = m[1].replace(/\$/g, '\\$')
    if (!has(m[3]) && new RegExp(String.raw`(?<![\w$.])${n}\s*\.`).test(code) && !new RegExp(String.raw`(?:if\s*\(\s*!?\s*|&&\s*|\|\|\s*|!\s*)${n}(?![\w$])|(?<![\w$.])${n}\s*(?:\?|&&|\|\||[!=]==?\s*null)`).test(code)) out.add(m[3])
  }
  return [...out]
}
// onclick="calculate()" and no such function in the whole page.
function undone(html, list) {
  // Another file or another language may hold it.
  if (list.some((s) => s.src) || /<script\b[^>]*\b(?:language|type)\s*=\s*["']?(?!(?:text|application)\/(?:java|ecma)script|javascript|module)/i.test(html)) return []
  const code = list.map((s) => s.code).join('\n'), out = new Set()
  for (const m of html.replace(/<script\b[^]*?<\/script\s*>/gi, '').matchAll(/\son(?:click|change|input|submit|keyup|keydown|load)\s*=\s*(["'])\s*(?:return\s+)?([A-Za-z_$][\w$]*)\s*\([^]*?\1/gi))
    if (!/^(?:alert|confirm|prompt|print|open|close|if|setTimeout|scrollTo|fetch)$/.test(m[2]) && !new RegExp(String.raw`(?<![\w$])${m[2].replace(/\$/g, '\\$')}(?![\w$])`).test(code)) out.add(m[2])
  return [...out]
}
function faults(html) {
  if (html.length > 3e6 || !/<script\b/i.test(html) || TEMPLATE.test(html)) return []
  const last = html.toLowerCase().lastIndexOf('<script')
  if (html.toLowerCase().indexOf('</script', last) < 0) return [`has a <script> in line ${lineOf(html, last)} that is never closed with </script>, so the page stays without it. The file was probably cut off`]
  const list = scripts(html), bad = list.map((s) => (s.src === undefined ? broken(s) : '')).find(Boolean)
  if (bad) return [bad]
  const code = bare(list.map((s) => s.code).join('\n')), gone = missing(html, code), none = undone(html, list), out = []
  if (gone.length) out.push(`has a script that asks for ${gone.slice(0, 6).map((s) => `"${s}"`).join(', ')}, and no element of the page has ${gone.length > 1 ? 'these ids' : 'this id'}, so the script stops there and the rest of the page stays empty. Give the right element ${gone.length > 1 ? 'these ids' : 'this id'}, or take the line out`)
  if (none.length) out.push(`has a button or field that calls ${none.slice(0, 4).map((s) => s + '()').join(', ')}, and no script of the page has such a function`)
  return out
}
module.exports = { faults, bracket, scripts }
