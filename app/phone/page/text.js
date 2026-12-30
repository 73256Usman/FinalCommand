// Draws the text of an answer. The model writes it, so nothing in it is trusted: every part becomes plain text in a node
// that is made here. There is no way for a tag, a script or a picture from elsewhere to get onto the page.
import { formula } from './formula.js'
export function make(tag, props = {}, ...children) {
  const n = Object.assign(document.createElement(tag), props)
  n.append(...children)
  return n
}
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), use = document.createElementNS('http://www.w3.org/2000/svg', 'use')
  use.setAttribute('href', '#i-' + name)
  svg.setAttribute('class', 'icon')
  svg.setAttribute('aria-hidden', 'true')
  svg.append(use)
  return svg
}
/** A button that puts a text on the clipboard and says so. */
export function copier(text, label = 'Copy') {
  const b = make('button', { type: 'button', className: 'copy', ariaLabel: label }, icon('copy'))
  b.onclick = async () => {
    try { await navigator.clipboard.writeText(text()) } catch { return }
    b.replaceChildren(icon('check'))
    b.ariaLabel = 'Copied'
    setTimeout(() => { b.replaceChildren(icon('copy')); b.ariaLabel = label }, 1500)
  }
  return b
}

// ---- The lines of an answer become blocks
const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([^`]*)$/, HEAD = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/, RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/
const ITEM = /^(\s*)([-*+•]|\d{1,9}[.)])(?:\s+(.*))?$/, QUOTE = /^ {0,3}> ?(.*)$/, UNDER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/
const table = (lines, i) => lines[i].includes('|') && i + 1 < lines.length && lines[i + 1].includes('-') && UNDER.test(lines[i + 1]) && cells(lines[i]).length === cells(lines[i + 1]).length
const begins = (lines, i) => FENCE.test(lines[i]) || HEAD.test(lines[i]) || RULE.test(lines[i]) || QUOTE.test(lines[i]) || ITEM.test(lines[i]) || /^\s*(?:\$\$|\\\[)/.test(lines[i]) || table(lines, i)
const deep = (line) => /^\s*/.exec(line)[0].length
function cells(line) {
  const out = ['']
  let code = false
  for (const m of line.trim().replace(/^\|/, '').matchAll(/\\\||`|\||[^\\`|]+|\\/g)) {
    if (m[0] === '`') code = !code
    if (m[0] === '|' && !code) out.push('')
    else out[out.length - 1] += m[0] === '\\|' ? '|' : m[0]
  }
  if (out.length > 1 && !out.at(-1).trim()) out.pop()
  return out.map((c) => c.trim())
}
export function blocks(lines) {
  const out = []
  let m
  for (let i = 0; i < lines.length; ) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }
    if ((m = FENCE.exec(line))) {
      const mark = m[1], cut = deep(line), body = []
      const end = (l) => { const t = l.trim(); return t.length >= mark.length && t === mark[0].repeat(t.length) }
      for (i++; i < lines.length && !end(lines[i]); i++) body.push(lines[i].slice(Math.min(cut, deep(lines[i]))))
      out.push({ k: 'code', name: m[2].trim().split(/[\s{]/)[0], text: body.join('\n') })
      i++
    } else if ((m = /^\s*(\$\$|\\\[)(.*)$/.exec(line))) {
      const end = m[1] === '$$' ? '$$' : '\\]', body = []
      let rest = m[2]
      for (; !rest.includes(end) && i + 1 < lines.length; rest = lines[++i]) body.push(rest)
      const at = rest.indexOf(end), after = at < 0 ? '' : rest.slice(at + 2)
      body.push(at < 0 ? rest : rest.slice(0, at))
      out.push({ k: 'sum', text: body.join('\n') })
      // Text behind the formula on the same line goes on as a paragraph.
      if (/[^\s.,]/.test(after)) lines = [...lines.slice(0, i + 1), after, ...lines.slice(i + 1)]
      i++
    } else if ((m = HEAD.exec(line))) {
      out.push({ k: 'head', n: m[1].length, text: m[2] })
      i++
    } else if (RULE.test(line)) {
      out.push({ k: 'rule' })
      i++
    } else if (QUOTE.test(line)) {
      const body = []
      for (; i < lines.length && lines[i].trim() && (QUOTE.test(lines[i]) || !begins(lines, i)); i++) body.push(QUOTE.exec(lines[i])?.[1] ?? lines[i])
      out.push({ k: 'quote', lines: body })
    } else if (table(lines, i)) {
      const align = cells(lines[i + 1]).map((c) => (/^:.*:$/.test(c) ? 'mid' : /:$/.test(c) ? 'end' : '')), rows = [cells(line)]
      for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes('|'); i++) rows.push(cells(lines[i]))
      out.push({ k: 'table', align, rows })
    } else if ((m = ITEM.exec(line))) {
      const base = m[1].length, count = /\d/.test(m[2]), from = parseInt(m[2]) || 0, items = []
      let gap = false
      for (; i < lines.length; i++) {
        const l = lines[i], x = ITEM.exec(l), in_ = deep(l)
        if (!l.trim()) { gap = true; items.at(-1).push(''); continue }
        if (x && in_ < base + 2 && /\d/.test(x[2]) === count && !RULE.test(l)) items.push([x[3] || ''])
        else if (in_ >= base + 2) items.at(-1).push(l.slice(Math.min(in_, base + m[2].length + 1)))
        else if (gap || begins(lines, i)) break
        else items.at(-1).push(l.trim())
        gap = false
      }
      out.push({ k: 'list', count, from, items })
    } else {
      const body = [line]
      for (i++; i < lines.length && lines[i].trim() && !begins(lines, i); i++) body.push(lines[i])
      out.push({ k: 'text', text: body.map((l) => l.trimStart()).join('\n') })
    }
  }
  return out
}

// ---- The words of a line
const SAFE = /^(?:https?|mailto):$/
function target(place) {
  try { const u = new URL(place); return SAFE.test(u.protocol) ? u.href : '' } catch { return '' }
}
const link = (place, ...inner) => make('a', { href: place, target: '_blank', rel: 'noopener noreferrer' }, ...inner)
// Finds the end of [ … ] or ( … ), with others of its kind inside.
function shut(text, i, a, b) {
  for (let n = 0, end = Math.min(text.length, i + 3000); i < end; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === a) n++
    else if (text[i] === b && !--n) return i
  }
  return -1
}
const SPELLED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: '\u00a0' }
const blank = (c) => !c || /\s/.test(c), sign = (c) => !!c && /[\p{P}\p{S}]/u.test(c)
/** `going` means that the text is still being written: a mark at its end that is not closed yet counts already. */
export function words(text, going = false, links = true) {
  const out = document.createDocumentFragment(), marks = []
  let plain = ''
  const put = (...n) => { if (plain) out.append(plain); plain = ''; out.append(...n) }
  for (let i = 0; i < text.length; ) {
    const c = text[i], rest = () => text.slice(i, i + 3000)
    let m
    if (c === '\\') {
      if ((m = /^\\\((.+?)\\\)/s.exec(rest()) || /^\\\[(.+?)\\\]/s.exec(rest()))) { put(formula(m[1])); i += m[0].length; continue }
      if (/[!-/:-@[-`{-~]/.test(text[i + 1] || '')) { plain += text[i + 1]; i += 2; continue }
      if (text[i + 1] === '\n') { i++; continue }
    } else if (c === '`') {
      const run = /^`+/.exec(rest())[0]
      let end = i + run.length
      for (;;) { end = text.indexOf(run, end); if (end < 0 || (text[end + run.length] !== '`' && text[end - 1] !== '`')) break; end++ }
      if (end >= 0 || (going && text[i + run.length])) {
        let code = text.slice(i + run.length, end < 0 ? undefined : end).replace(/\n/g, ' ')
        if (/^ .* $/.test(code) && code.trim()) code = code.slice(1, -1)
        put(make('code', { textContent: code }))
        i = end < 0 ? text.length : end + run.length
        continue
      }
      plain += run
      i += run.length
      continue
    } else if (c === '$') {
      // Money is no formula: a formula begins and ends right at its sign and has something to calculate with in it.
      m = /^\$\$(.+?)\$\$/s.exec(rest()) || /^\$(?![\s$])((?:\\.|[^\\$\n])+?)(?<!\s)\$(?![\d\w])/.exec(rest())
      if (m && /[\\^_={}+<>]|^[a-zA-Z]$|^-?[\d.,]+$/.test(m[1])) { put(formula(m[1])); i += m[0].length; continue }
    } else if (c === '[' || (c === '!' && text[i + 1] === '[')) {
      const from = c === '!' ? i + 1 : i, end = shut(text, from, '[', ']')
      if (end > 0 && text[end + 1] === '(') {
        const stop = shut(text, end + 1, '(', ')'), name = text.slice(from + 1, end)
        if (stop > 0 || going) {
          const place = target((/^\s*(?:<([^>]*)>|(\S*))/.exec(text.slice(end + 2, stop < 0 ? undefined : stop)) || []).slice(1).find(Boolean) || '')
          // A picture from elsewhere is not loaded, because its address could carry something away. It is a link here.
          const inner = c === '!' ? 'Picture' + (name ? ': ' + name : '') : words(name, false, false)
          put(...(place && stop > 0 && links ? [link(place, inner)] : [inner]))
          i = stop < 0 ? text.length : stop + 1
          continue
        }
      }
    } else if (c === '&') {
      if ((m = /^&(amp|lt|gt|quot|apos|nbsp|#39);/.exec(rest()))) { plain += SPELLED[m[1]]; i += m[0].length; continue }
    } else if (c === '<') {
      if ((m = /^<br\s*\/?>/i.exec(rest()))) { put(make('br')); i += m[0].length; continue }
      if ((m = /^<(su[bp]|kbd|u|mark)>([^<]{1,200})<\/\1>/i.exec(rest()))) { put(make(m[1].toLowerCase(), {}, words(m[2], false, links))); i += m[0].length; continue }
      if (links && (m = /^<(https?:\/\/[^\s<>]+)>/i.exec(rest())) && target(m[1])) { put(link(target(m[1]), m[1])); i += m[0].length; continue }
    } else if (links && (c === 'h' || c === 'H') && !/[\p{L}\p{N}]$/u.test(plain) && (m = /^https?:\/\/[^\s<>"`]+/i.exec(rest()))) {
      let place = m[0].replace(/[.,:;!?'*_~\]]+$/, '')
      while (place.endsWith(')') && place.split(')').length > place.split('(').length) place = place.slice(0, -1).replace(/[.,:;!?'*_~\]]+$/, '')
      if (target(place)) { put(link(target(place), place.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/$/, ''))); i += place.length; continue }
    } else if (c === '*' || c === '_' || c === '~') {
      const run = new RegExp('^\\' + c + '+').exec(rest())[0], n = run.length, a = text[i - 1], b = text[i + n]
      const left = !blank(b) && (!sign(b) || blank(a) || sign(a)), right = !blank(a) && (!sign(a) || blank(b) || sign(b))
      if (c !== '~' || n === 2) {
        const node = document.createTextNode(run)
        put(node)
        marks.push({ c, n, all: n, node, open: left && (c !== '_' || !right || sign(a)), close: right && (c !== '_' || !left || sign(b)) })
        i += n
        continue
      }
      plain += run
      i += n
      continue
    } else if (c === '\n') {
      plain = plain.trimEnd()
      put(make('br'))
      i++
      continue
    }
    plain += c
    i++
  }
  put()
  join(marks, out, going)
  return out
}
// Bold, slanted and struck out: every closing mark looks for the nearest opening one of its kind.
function join(marks, out, going) {
  const wrap = (open, close, n) => {
    const e = document.createElement(open.c === '~' ? 'del' : n === 2 ? 'strong' : 'em')
    while (open.node.nextSibling && open.node.nextSibling !== close?.node) e.append(open.node.nextSibling)
    open.node.after(e)
    for (const x of [open, close]) if (x) { x.n -= n; x.node.data = x.node.data.slice(n); if (!x.n) x.node.remove() }
  }
  for (let i = 0; i < marks.length; i++) {
    const close = marks[i]
    for (let o = i - 1; close.close && close.n && o >= 0; o--) {
      const open = marks[o]
      if (open.c !== close.c || !open.open || !open.n || ((open.close || close.open) && !((open.all + close.all) % 3) && (open.all % 3 || close.all % 3))) continue
      wrap(open, close, open.n > 1 && close.n > 1 ? 2 : 1)
      for (const x of marks.splice(o + 1, i - o - 1)) x.n = 0
      i = marks.indexOf(close)
      // The same two may have more to say: three stars are bold and slanted.
      o = open.n ? o + 1 : o
    }
  }
  if (!going) return
  for (const open of marks.reverse()) if (open.open && open.n && open.n < 4 && open.node.nextSibling) wrap(open, null, open.n > 1 ? 2 : 1)
}

// ---- Blocks become nodes
function node(b, going) {
  if (b.k === 'code') return make('div', { className: 'code' }, make('div', { className: 'codeTop' }, make('span', { textContent: b.name }), copier(() => b.text, 'Copy the code')), make('pre', { tabIndex: 0 }, make('code', { textContent: b.text })))
  if (b.k === 'sum') return make('div', { className: 'sum' }, formula(b.text, true))
  if (b.k === 'rule') return make('hr')
  if (b.k === 'head') return make('h' + Math.min(6, b.n + 1), { dir: 'auto' }, words(b.text, going))
  if (b.k === 'quote') return make('blockquote', {}, ...inner(b.lines, going))
  if (b.k === 'table') {
    const row = (r, tag) => make('tr', {}, ...b.rows[0].map((_, i) => make(tag, { className: b.align[i] || '', dir: 'auto' }, words(r[i] || ''))))
    return make('div', { className: 'table', tabIndex: 0 }, make('table', {}, make('thead', {}, row(b.rows[0], 'th')), make('tbody', {}, ...b.rows.slice(1).map((r) => row(r, 'td')))))
  }
  if (b.k === 'list') {
    const list = make(b.count ? 'ol' : 'ul', {}, ...b.items.map((lines, i) => {
      const task = /^\[([ xX])\]\s+/.exec(lines[0]), li = make('li', { dir: 'auto' })
      if (task) { li.className = 'task'; li.append(make('span', { className: task[1] === ' ' ? 'box' : 'box on', role: 'img', ariaLabel: task[1] === ' ' ? 'Open' : 'Done' }, ...(task[1] === ' ' ? [] : [icon('check')]))); lines = [lines[0].slice(task[0].length), ...lines.slice(1)] }
      li.append(...inner(lines, going && i === b.items.length - 1, true))
      return li
    }))
    if (b.count && b.from !== 1) list.start = b.from
    return list
  }
  return make('p', { dir: 'auto' }, words(b.text, going))
}
function inner(lines, going, tight) {
  const all = blocks(lines)
  // A point of a list with a single line needs no paragraph of its own.
  return all.map((b, i) => (tight && b.k === 'text' && !i ? words(b.text, going && all.length === 1) : node(b, going && i === all.length - 1)))
}
/** Draws an answer into `place`. While it grows only the blocks that changed are drawn again, usually the last one. */
export function draw(place, text, going = false) {
  const now = blocks(text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')), kept = place.kept || []
  place.kept = now.map((b, i) => {
    const live = going && i === now.length - 1, key = JSON.stringify(b) + live
    if (kept[i]?.key === key) return kept[i]
    const made = node(b, live)
    if (kept[i]) kept[i].node.replaceWith(made)
    else place.append(made)
    return { key, node: made }
  })
  for (const old of kept.slice(now.length)) old.node.remove()
}
