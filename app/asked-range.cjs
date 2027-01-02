'use strict'
// "Put them next to each other in Q2 to V2": the model wrote the six right values down column Q, read them back from there and said that they stand in Q2:V2 (issue 379).
// No step was wrong by itself. So after a script saved the workbook, the cells that the request names are compared with the attached original.
const fs = require('node:fs'), path = require('node:path')
const CELL = String.raw`\$?([A-Z]{1,3})\$?([1-9]\d{0,6})\b`, RANGE = new RegExp(String.raw`\b(?:(?:put|place|write|enter|insert|paste|copy|move|list|need|want|show|results?|answers?|values?)\b[^.!?;\n]{0,140}?\b(?:in|into|to|at|inside)|fill(?:\s+in)?)\s+(?:(?:the\s+)?(?:[a-z]+\s+)?(?:cells?|range)\s+)?${CELL}\s*(?::|-|–|to|through)\s*${CELL}`, 'g')
const number = (s) => [...s].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0), letter = (n) => (n > 26 ? letter(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26))
// The one range that the request wants filled. "Compare Q1 to Q4" speaks of quarters.
function range(ask) {
  const all = [...String(ask || '').replace(/\b(?:Put|Place|Write|Enter|Insert|Paste|Copy|Move|List|Fill|Show)\b/g, (x) => x.toLowerCase()).matchAll(RANGE)].filter(([, a, r, b, s]) => !(a === b && /^[QH]$/.test(a) && +r < 5 && +s < 5)).map(([, a, r, b, s]) => ({ left: number(a), top: +r, right: number(b), bottom: +s }))
  const one = all[0]
  return one && new Set(all.map((x) => Object.values(x).join())).size === 1 && one.left <= one.right && one.top <= one.bottom && (one.right - one.left + 1) * (one.bottom - one.top + 1) < 2000 ? one : null
}
// "I need the category values in my report below, D17 to D22", "do D4 to D15 please": no word says that the result goes there. The workbook does, when the cells are empty.
const NAMED = new RegExp(String.raw`(?<![\w$:!])${CELL}\s*(?::|-|–|to|through)\s*${CELL}`, 'g'), STAYS = /\b(?:empty|blank|leave|keep|skip|ignore|delete|remove|hide|without|except|not|never|from|of|between)\b[^.!?;\n]{0,25}$|n['’]t\b[^.!?;\n]{0,25}$|[a-z]\($/i
function gap(ask) {
  const s = String(ask || ''), all = [...s.matchAll(NAMED)].filter((m) => !(m[1] === m[3] && /^[QH]$/.test(m[1]) && +m[2] < 5 && +m[4] < 5) && !/^[FC]Y$/.test(m[1]) && !STAYS.test(s.slice(0, m.index))).map(([, a, r, b, t]) => ({ left: number(a), top: +r, right: number(b), bottom: +t, gap: true }))
  const one = all[0]
  return one && new Set(all.map((x) => Object.values(x).join())).size === 1 && one.left <= one.right && one.top <= one.bottom && (one.right - one.left + 1) * (one.bottom - one.top + 1) < 2000 ? one : null
}
// "Requests R1 to R4" and "FY2018 to FY2020" are no cells: these lie beside or below what the sheet holds.
const near = ({ rows }, at) => rows.size > 0 && at.top <= Math.max(...rows.keys()) + 12 && at.left <= Math.max(...[...rows.values()].flatMap((r) => [...r.keys()])) + 4
// Excel stores 4.9 as 4.9000000000000004 and openpyxl saves it as 4.9: the same number, so the cell is not new.
const same = (v) => /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(v) && /[.e]/i.test(v) ? String(Number(v)) : v
const cells = (sheet) => new Map([...(sheet?.rows || [])].flatMap(([r, row]) => [...row].map(([c, o]) => [`${letter(c)}${r}`, o.f ? '=' + (o.x || o.v) : same(o.v)])))
// The note behind the result of a script. Empty where the named cells hold something new, or where that cannot be told.
function missed(ask, messages, said, folder) {
  const at = range(ask) || gap(ask)
  if (!at || (at.left === at.right && at.top === at.bottom) || !folder || !/"fileChanges":\s*\[/.test(said)) return ''
  let saved = []
  try { saved = (JSON.parse(said).fileChanges || []).map((s) => /^(?:created|changed|saved) (.+?\.xls[xm])(?= \(|, but NOTHING|$)/i.exec(s)?.[1]).filter(Boolean) } catch {}
  const given = [...new Set(messages.filter((m) => m.role === 'user').flatMap((m) => [...(typeof m.content === 'string' ? m.content : (m.content || []).map((p) => p.text || '').join('\n')).matchAll(/\\?"readOnlyCopy\\?":\s*\\?"([^"]+?\.xls[xm])\\?"/gi)].map((x) => x[1].replace(/\\\\/g, '\\'))))]
  if (saved.length !== 1 || given.length !== 1) return ''
  const file = path.resolve(folder, saved[0]), { grids } = require('./defects.cjs')
  if ([file, given[0]].some((f) => !fs.existsSync(f) || fs.statSync(f).size > 2e6)) return ''
  const before = grids(given[0]), now = grids(file), inside = [], name = (c, r) => `${letter(c)}${r}`
  for (let r = at.top; r <= at.bottom; r++) for (let c = at.left; c <= at.right; c++) inside.push(name(c, r))
  // A workbook of its own has nothing to compare with.
  const pairs = now.map((s) => [cells(before.find((x) => x.name === s.name)), cells(s), s.name, before.some((x) => x.name === s.name)])
  if (!pairs.some((p) => p[3]) || (at.gap && (!before.some((s) => near(s, at)) || pairs.some(([a]) => inside.some((x) => a.get(x)))))) return ''
  const differs = pairs.map(([a, b]) => inside.filter((x) => (a.get(x) || '') !== (b.get(x) || ''))), line = at.top === at.bottom || at.left === at.right
  // The first cell of the range and then on in the wrong direction.
  const off = pairs.map(([a, b]) => [...b.keys()].filter((x) => !inside.includes(x) && (a.get(x) || '') !== b.get(x))), flat = at.top === at.bottom
  const turned = (i) => line && differs[i].every((x) => x === inside[0]) && off[i].filter((x) => (flat ? new RegExp(`^${letter(at.left)}\\d`).test(x) : new RegExp(`\\D${at.top}$`).test(x))).length > 1
  const i = differs.every((d) => !d.length) ? off.findIndex((o) => o.length) : differs.some((d, k) => d.length && !turned(k)) ? -1 : differs.findIndex((d, k) => d.length && turned(k))
  if (i < 0) return ''
  const [, b, sheet] = pairs[i], full = inside.filter((x) => b.get(x)), empty = inside.length - full.length, where = `${inside[0]}:${inside.at(-1)}`, few = (l) => l.slice(0, 8).join(', ') + (l.length > 8 ? ` and ${l.length - 8} more` : '')
  return `\nNOT WHERE IT WAS ASKED FOR: the request wants the result in ${where}. In ${path.basename(file)} ${differs[i].length ? `only ${differs[i][0]} of these cells is new` : `nothing in ${where} is different from the original`}${empty ? `, and ${empty} of its ${inside.length} cells are empty` : ''}. The script wrote into ${few(off[i])}${now.length > 1 ? ` on the sheet "${sheet}"` : ''}.${line ? ` ${where} is one ${flat ? 'ROW, from left to right' : 'COLUMN, from top to bottom'}: for i, v in enumerate(values): ws.cell(row=${flat ? at.top : `${at.top} + i`}, column=${flat ? `${at.left} + i` : at.left}).value = v.` : ''} Open the original again, so that the cells written by mistake are as they were, write the result there and save. If this step was only a part of the work, go on.`
}
module.exports = { missed, range }
