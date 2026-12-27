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
    else if (!type || /^(?:text|application)\/(?:java|ecma)script$|^module$/.test(type)) out.push({ code: m[2], module: type === 'module', at: m.index + m[0].indexOf('>') + 1, line: lineOf(html, m.index + m[0].indexOf('>') + 1) })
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
    // "new Chart(ctx, {type: 'line', data: {...}}, options: {...}})": every bracket has its partner, and one "}" still stands too early. Between ( and ) or in
    // a list no name with a colon can follow a comma, so the object before it goes on there.
    if (ch === ':' && /^[([]$/.test(open.at(-1)?.ch || '')) {
      const m = /\}(\s*),(\s*)(["']?)([\w$-]+)\3\s*$/.exec(code.slice(Math.max(0, i - 300), i))
      if (m) { const at = i - m[0].length; return { line: line(at), at, early: true, said: `the last "}" there (${short(code.slice(0, at + 1).split('\n').at(-1), 70)}) closes the object too early, since "${m[4]}:" after it still belongs into it. Take that one "}" out there, and put it in after the last part of the object` } }
    }
    if (END[ch]) open.push({ ch, at: i, after: last })
    if (PAIR[ch]) {
      const was = open.pop()
      if (!was) return { line: line(i), at: i, extra: true, said: `the "${ch}" there closes nothing` }
      if (was.ch !== PAIR[ch]) return { line: line(i), at: i, was, said: `the "${ch}" there comes while the "${was.ch}" of line ${'\0' + line(was.at) + '\0'} is still open (${short(code.split('\n')[line(was.at) - 1], 70)}), so a "${END[was.ch] || '}'}" is missing before it` }
    }
    if (!/\s/.test(ch)) last = /[\w$)\]]/.test(ch) ? 'x' : ch
  }
  const was = open.at(-1)
  return was ? { line: line(was.at), said: `the "${was.ch}" of line ${'\0' + line(was.at) + '\0'} is never closed (${short(code.split('\n')[line(was.at) - 1], 70)})` } : null
}
// "new Chart(ctx, {type: 'line', options: {...}});" with one "}" too few: small models lose count, and then repair another line. Inside an object the
// missing bracket can only stand before the one that does not fit. In a block of steps it can stand anywhere, so there the line has to begin with it,
// just as far in as the line that opened the block. What the app puts in is only kept when the script can be read after it.
function certain(code, { at, was }) {
  const text = (i) => { const a = code.lastIndexOf('\n', i - 1) + 1, b = code.indexOf('\n', i); return code.slice(a, b < 0 ? undefined : b) }
  if (was.ch === '(' || was.ch === '[') return true
  if (was.ch !== '{') return false
  const before = code.slice(0, was.at).trimEnd()
  if (/[(,=:[?]$/.test(before) && !/=>$/.test(before)) return true
  const far = (l) => /^\s*/.exec(l)[0].length, own = code.lastIndexOf('\n', at - 1) + 1
  return !code.slice(own, at).trim() && code.lastIndexOf('\n', at) > was.at && far(text(at)) === far(text(was.at))
}
function patch(code, module) {
  const put = []
  for (let i = 0; i < 4; i++) {
    try { parse(code, module); return put.length ? { code, put } : null } catch (e) { if (e?.name !== 'SyntaxError') return null }
    const b = i < 3 && bracket(code)
    // One bracket too many, with nothing open at all: without it the rest reads as it was meant, or it does not read.
    if (b?.extra || b?.early) { put.push({ ch: code[b.at], at: b.at, out: true }); code = code.slice(0, b.at) + code.slice(b.at + 1); continue }
    if (!b?.was || !certain(code, b)) return null
    const ch = END[b.was.ch]
    code = code.slice(0, b.at) + ch + code.slice(b.at)
    put.push({ ch, at: b.at })
  }
  return null
}
// The whole text of a page or script with the missing brackets in place, and where they went. Null when there is nothing to do or no certain place.
// What the reader of a browser says about a script, and in which line of it.
function reader(code) { try { parse(code, false); return '' } catch (e) { reader.line = Number(/^page:(\d+)/m.exec(e.stack || '')?.[1] || 1); return e?.name === 'SyntaxError' ? String(e.message) : '' } }
function mend(text, file) {
  const js = /\.[cm]?js$/i.test(file)
  if ((!js && !/\.html?$/i.test(file)) || text.length > 3e6 || (!js && TEMPLATE.test(text))) return null
  const list = js ? [{ code: text, at: 0, module: /^\s*(?:import|export)\b/m.test(text) }] : scripts(text).filter((s) => s.src === undefined)
  const put = []
  let out = text, moved = 0
  for (const s of list) {
    const done = patch(s.code, s.module)
    if (!done) continue
    out = out.slice(0, s.at + moved) + done.code + out.slice(s.at + moved + s.code.length)
    put.push(...done.put.map((p) => ({ ...p, at: p.at + s.at + moved, line: lineOf(out, p.at + s.at + moved) })))
    moved += done.code.length - s.code.length
  }
  return put.length ? { text: out, put } : null
}
// The call that is about to write such a file. Changed here, the chat and the file hold the same text.
function before(call, folder, turn) {
  const name = call.function?.name
  if (name !== 'write' && name !== 'edit') return
  try {
    const args = JSON.parse(call.function.arguments), file = require('node:path').resolve(folder || '.', String(args.file_path || ''))
    if (!/\.(?:html?|[cm]?js)$/i.test(file)) return
    const page = /\.html?$/i.test(file), dir = require('node:path').dirname(file)
    let done, tied = null
    if (name === 'write') {
      done = mend(String(args.content ?? ''), file); if (done) args.content = done.text
      if (page) {
        const run = require('./page-run.cjs'), near = run.reach(String(args.content ?? ''))
        if (near) args.content = near.text
        const fit = run.heal(String(args.content ?? ''), dir)
        if (fit) args.content = fit.text
        tied = run.tie(String(args.content ?? ''), dir) || (near || fit) && { text: String(args.content), tied: '' }
        if (tied) (args.content = tied.text), (tied.tied = [near?.said, fit?.said, tied.tied].filter(Boolean).join(', and it '))
      }
    }
    else {
      const fs = require('node:fs'), old = String(args.old_string ?? ''), near = page && require('./page-run.cjs').reach(String(args.new_string ?? '')), now = near?.text ?? String(args.new_string ?? '')
      if (!old || !now || args.replace_all || fs.statSync(file).size > 3e6) return
      const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), at = text.indexOf(old)
      if (at < 0 || text.indexOf(old, at + 1) >= 0) return
      done = mend(text.slice(0, at) + now + text.slice(at + old.length), file)
      // Only the lines of this step are the model's to change here.
      let all = done?.text ?? text.slice(0, at) + now + text.slice(at + old.length), end = all.length - (text.length - at - old.length)
      if (done?.put.some((p) => p.at < at || p.at > end)) done = null, (all = text.slice(0, at) + now + text.slice(at + old.length)), (end = at + now.length)
      // A block can follow these lines when they do not end inside a script, a style or a tag.
      // The line that declares a name often stands above these lines, and then the step takes in both.
      const fit = page && require('./page-run.cjs').heal(all, dir)
      if (fit && Math.max(end + fit.text.length - all.length, fit.end) - Math.min(at, fit.at) < 9000) {
        const from = Math.min(at, fit.at), rest = Math.min(all.length - end, fit.text.length - fit.end)
        args.old_string = text.slice(from, text.length - rest); args.new_string = fit.text.slice(from, fit.text.length - rest)
        call.function.arguments = JSON.stringify(args)
        if (turn) (turn.mended ??= new Map()).set(file.toLowerCase(), Object.assign(done?.put || [], { tied: [near?.said, fit.said].filter(Boolean).join(', and it ') }))
        return
      }
      const open = all.slice(0, end).replace(/<!--[^]*?-->/g, ''), out = open.lastIndexOf('>') > open.lastIndexOf('<') && !/<(script|style|select|textarea|svg)\b(?![^]*<\/\1\s*>)/i.test(open.slice(Math.max(...['script', 'style', 'select', 'textarea', 'svg'].map((t) => open.toLowerCase().lastIndexOf('</' + t)), 0)))
      if (page && out) tied = require('./page-run.cjs').tie(all, dir, (block) => all.slice(0, end) + '\n' + block.trimEnd() + all.slice(end))
      if (!done && !tied && !near) return
      if (near) (tied ||= { text: all, tied: '' }).tied = [near.said, tied.tied].filter(Boolean).join(', and it ')
      args.new_string = tied ? tied.text.slice(at, tied.text.length - (text.length - at - old.length)) : all.slice(at, end)
    }
    if (!done && !tied) return
    call.function.arguments = JSON.stringify(args)
    if (turn) (turn.mended ??= new Map()).set(file.toLowerCase(), Object.assign(done?.put || [], { tied: tied?.tied || '' }))
  } catch {}
}
// What an import or export means only a module knows. Everything else in it reads like a function that may wait.
const plain = (code) => code.replace(/^[ \t]*import\b(?!\s*[(.])[^;\n{]*(?:\{[^}]*\}[^;\n]*)?;?/gm, (s) => s.replace(/[^\n]/g, ' ')).replace(/^([ \t]*)export\s+default\b/gm, '$1void  ').replace(/^([ \t]*)export\s+(?=(?:async|function|class|const|let|var)\b)/gm, '$1')
const parse = (code, module, line = 1) => new vm.Script(module ? `(async()=>{${plain(code)}\n})` : code, { filename: 'page', lineOffset: line - 1 })
// The first part of an object literal in this line that is worked out and has no name.
function unnamed(text) {
  for (const m of text.matchAll(/(?:[(,=:[]|\breturn|=>\s*\()\s*\{/g)) {
    let deep = 0, from = m.index + m[0].length, i = from
    const parts = []
    for (; i < text.length; i++) {
      const ch = text[i]
      if (/["'`]/.test(ch)) { const end = text.indexOf(ch, i + 1); if (end < 0) break; i = end } else if (/[([{]/.test(ch)) deep++
      else if (/[)\]}]/.test(ch) && --deep < 0) { parts.push(text.slice(from, i)); break } else if (ch === ',' && !deep) parts.push(text.slice(from, i)), (from = i + 1)
    }
    if (deep >= 0 || parts.length < 2 || parts.some((p) => /;|\b(?:const|let|var|if|for|return)\b/.test(p))) continue
    const bad = parts.map((p) => p.trim()).find((p) => p && !/^(?:[\w$]+|\.\.\.[^]+|(?:(?:async|get|set)\s+)?(?:[\w$]+|"[^"]*"|'[^']*'|\[[^\]]*\])\s*(?::|\()[^]*)$/.test(p))
    if (bad) return bad
  }
  return ''
}
function broken({ code, module, line }) {
  // The first line stays where it is, so that the numbers of the lines are those of the file.
  try { parse(code, module, line); return '' } catch (e) {
    if (e?.name !== 'SyntaxError') return ''
    const at = Number(/^page:(\d+)/.exec(e.stack)?.[1]) || line, text = code.split('\n')[at - line] || '', b = bracket(code)
    // "{m, cash - burn * m}": an object needs a name for every value that is worked out.
    const loose = !b && /^Unexpected (?:token|string|number|identifier)/.test(e.message) ? unnamed(text) : ''
    const hint = loose ? `: in { } every value that is worked out needs a name in front of it, and "${short(loose, 60)}" has none. Write it as name: ${short(loose, 60)}, with the name that the rest of the script reads` : b ? `: ${b.line + line - 1 === at ? '' : `line ${b.line + line - 1}, `}${b.said.replace(/\0(\d+)\0/g, (_, n) => +n + line - 1)}` : ''
    return `has a script that no browser can read, so nothing on the page works and no number shows: ${e.message} in line ${at}${text.trim() ? ` (${short(text)})` : ''}${hint}`
  }
}
// "const mrr = mrr * growth": the new name covers the old one from the start of the block, so the script stops there with an error.
function itself({ code, line }) {
  for (const m of code.matchAll(/(?<![\w$.])(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=(?![=>])\s*/g)) {
    const before = code.slice(code.lastIndexOf('\n', m.index) + 1, m.index), from = m.index + m[0].length
    if (/\/\/|^\s*\*/.test(before) || (before.match(/["'\x60]/g) || []).length % 2) continue
    let deep = 0, end = from
    for (; end < code.length && end < from + 400; end++) { const ch = code[end]; if (/[([{]/.test(ch)) deep++; else if (/[)\]}]/.test(ch) && --deep < 0) break; else if (!deep && /[;,\n]/.test(ch)) break }
    // What a function does later, and what stands in quotation marks, is no use of the name here.
    const all = code.slice(from, end), cut = all.search(/=>|\bfunction\b|\/\//), first = cut < 0 ? all : all.startsWith('=>', cut) ? all.slice(0, cut).replace(/(?:\([^()]*\)|[\w$]+)\s*$/, '') : all.slice(0, cut)
    const value = first.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, '""').replace(/`(?:\\.|[^`\\])*`/g, (t) => ' ' + [...t.matchAll(/\$\{([^}]*)\}/g)].map((x) => x[1]).join(' ') + ' ')
    if (new RegExp(String.raw`(?<![\w$.]|typeof\s)${m[1].replace(/\$/g, '\\$')}(?![\w$]|\s*(?:=>|:(?!:)))`).test(value)) {
      const at = line + lineOf(code, m.index) - 1
      return `has a script that stops in line ${at} (${short(code.split('\n')[at - line], 90)}), so what comes after it never runs: it uses "${m[1]}" to work out the new "${m[1]}" of the same name, and that one has no value yet. Give the new one another name`
    }
  }
  return ''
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
// A card and a field that are both called "cash". The script gets the first of them, and a card has no value.
function twice(html, code) {
  const seen = new Map(), out = []
  const page = html.replace(/<!--[^]*?-->|<(script|template|style)\b[^]*?<\/\1\s*>/gi, (s) => s.replace(/[^\n]/g, ' '))
  for (const m of page.matchAll(/<([a-z][\w-]*)\b(?:"[^"]*"|'[^']*'|[^"'>])*?\sid\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))/gi)) { const id = m[2] ?? m[3] ?? m[4]; seen.set(id, [...(seen.get(id) || []), { tag: m[1].toLowerCase(), line: lineOf(page, m.index) }]) }
  for (const [id, list] of seen) {
    const field = (t) => /^(?:input|select|textarea|canvas)$/.test(t), other = list.findIndex((x) => field(x.tag))
    if (list.length > 1 && other > 0 && !field(list[0].tag) && new RegExp(String.raw`(["'\x60])#?${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\1`).test(code)) out.push({ id, first: list[0], other: list[other] })
  }
  return out
}
function faults(html, folder) {
  if (html.length > 3e6 || !/<script\b/i.test(html) || TEMPLATE.test(html)) return []
  const last = html.toLowerCase().lastIndexOf('<script')
  if (html.toLowerCase().indexOf('</script', last) < 0) return [`has a <script> in line ${lineOf(html, last)} that is never closed with </script>, so the page stays without it. The file was probably cut off`]
  const list = scripts(html), bad = list.map((s) => (s.src === undefined ? broken(s) : '')).find(Boolean)
  if (bad) return [bad]
  const own = list.map((s) => (s.src === undefined ? itself(s) : '')).find(Boolean)
  if (own) return [own]
  const code = bare(list.map((s) => s.code).join('\n')), gone = missing(html, code), none = undone(html, list), out = []
  if (gone.length) out.push(`has a script that asks for ${gone.slice(0, 6).map((s) => `"${s}"`).join(', ')}, and no element of the page has ${gone.length > 1 ? 'these ids' : 'this id'}, so the script stops there and the rest of the page stays empty. Give the right element ${gone.length > 1 ? 'these ids' : 'this id'}, or take the line out`)
  if (none.length) out.push(`has a button or field that calls ${none.slice(0, 4).map((s) => s + '()').join(', ')}, and no script of the page has such a function`)
  // What only shows when the script runs.
  if (out.length) return out
  const same = twice(html, code)
  if (same.length) out.push(`uses ${same.length > 1 ? 'the ids' : 'the id'} ${same.slice(0, 5).map((s) => `"${s.id}" (<${s.first.tag}> in line ${s.first.line} and <${s.other.tag}> in line ${s.other.line})`).join(', ')} for two elements. getElementById always gives the first one, so the script never reaches the <${same[0].other.tag}>. Give each <${same[0].other.tag}> an id of its own, such as "${same[0].id}-input", and use it in the script`)
  out.push(...require('./page-run.cjs').tell(html, folder))
  return out
}
module.exports = { reader, faults, bracket, scripts, mend, before }
