'use strict'
// A page can run without any error and still not be what was asked for: a calculator without the sliders, one that opens with zeros although the
// numbers stand in a file beside it, a slider that nothing listens to. Whoever only reads the script takes such a page for finished.
const fs = require('node:fs'), path = require('node:path')
const list = (l, n = 5) => l.slice(0, n).join(', ') + (l.length > n ? ' and others' : '')
const nice = (n) => (Math.abs(n) >= 1000 ? n.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(n))
// Every number that a text shows. "$1.8M" and "255k" stand for a rounded one.
function shown(text) {
  const out = []
  for (const m of text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s?(k|m|bn|b|thousand|million|billion)?(?![\w])/gi)) {
    const n = +m[1].replace(/,/g, ''), by = m[2] ? { k: 1e3, t: 1e3, m: 1e6, b: 1e9 }[m[2][0].toLowerCase()] : 1
    out.push([n * by, by > 1 ? Math.max(by * 0.05, n * by * 0.006) : n >= 1000 ? 0.51 : 0.051])
  }
  return out
}
const there = (n, all) => [n, n * 100].some((v) => all.some(([x, near]) => Math.abs(Math.abs(v) - x) <= near))
// The numbers of the files that the request means: named in it, or the only data file of the folder where it says "the numbers here".
function given(asked, folder, page, small) {
  const out = []
  try {
    const all = fs.readdirSync(folder).filter((f) => /\.json$/i.test(f) && !/^(?:package(?:-lock)?|tsconfig|manifest|composer|settings)\b/i.test(f)), low = asked.toLowerCase(), born = page ? fs.statSync(page).birthtimeMs : Infinity
    const named = all.filter((f) => low.includes(f.toLowerCase())), mean = named.length ? named : all.length === 1 && /\b(?:numbers?|data|metrics?|figures|values?|file|json)\b[^.!?\n]{0,30}\b(?:here|in (?:this|the|my) (?:folder|directory|project|file)|provided|attached|given)\b|\bthe (?:json|data|metrics) (?:file|here)\b/i.test(asked) ? all : []
    for (const f of mean.slice(0, 2)) {
      const at = path.join(folder, f), info = fs.statSync(at)
      if (info.size > 20000 || info.mtimeMs > born) continue
      const walk = (v, k) => { if (typeof v === 'number') out.push({ name: k, n: v, file: f }); else if (v && typeof v === 'object' && !Array.isArray(v)) for (const [a, b] of Object.entries(v)) walk(b, a) }
      walk(JSON.parse(fs.readFileSync(at, 'utf8')), '')
    }
  } catch {}
  return out.length <= 14 ? out.filter((x) => small || Math.abs(x.n) > 1) : []
}
// "with sliders, a cash chart and a table": the parts that the request names, and how each one looks in a page.
const PARTS = [
  { word: /(?<!\b(?:no|without|image|photo|hero|content|testimonial|picture|logo|product|not) )\bsliders?\b(?! (?:of|with|showing) (?:images|photos|pictures|testimonials))/i, not: /\b(?:image|photo|hero|testimonial|content|product|logo) sliders?\b|\bcarousel\b|\bslideshow\b/i, name: 'sliders', has: /(?<!\[)\btype\s*[=:]\s*\\?["'`]?range\b|["']type["']\s*,\s*["']range["']|\brole\s*=\s*["']?slider|noUiSlider/i, how: 'Give each value that can be changed an <input type="range"> with min, max, step and value' },
  { word: /(?<!\b(?:no|without|org|flow|seating|organi[sz]ation) )\b(?:chart|graph)s?\b/i, name: 'chart', has: /<canvas\b|<svg\b|createElementNS|createElement\(\s*["'`]canvas|\b(?:Plotly|echarts|d3|ApexCharts|Highcharts)\b|<(?:div|span|ul|section)\b[^>]*\b(?:class|id)\s*=\s*["'][^"']*(?:chart|graph|bar)|<img\b|className\s*=\s*["'`][^"'`]*bar/i, how: 'Draw it on a <canvas> or as an <svg>' },
  { word: /(?<!\b(?:no|without) )\b(?:projection|data|comparison|price|pricing|summary|results?|monthly) tables?\b|\b(?:and|with) (?:a|the) table\b(?! (?:tennis|reserv|book|for|of|top|lamp))/i, name: 'table', has: /<table\b|createElement\(\s*["'`]table|display\s*:\s*(?:table|grid)|\brole\s*=\s*["']?(?:table|grid)/i, how: 'Put the rows into a <table>' },
]
function lacks(html, asked) {
  const bare = html.replace(/<!--[^]*?-->/g, '').replace(/<style\b[^]*?<\/style\s*>/gi, (s) => (/display\s*:\s*(?:table|grid)/i.test(s) ? 'display:table' : ''))
  return PARTS.filter((p) => p.word.test(asked) && !p.not?.test(asked) && !p.has.test(bare))
}
function faults(file, asked, folder) {
  let html
  try { html = fs.readFileSync(file, 'utf8') } catch { return [] }
  if (!/<body\b|<div\b/i.test(html) || html.length > 3e6) return []
  const out = [], none = lacks(html, asked)
  if (none.length) out.push(`has no ${none.map((p) => p.name).join(' and no ')}, although the request names ${none.length > 1 ? 'them' : none[0].name === 'sliders' ? 'them' : 'it'}. ${none.map((p) => p.how).join('. ')}`)
  const look = require('./page-run.cjs').look(html, folder)
  if (!look) return out
  const want = given(asked, folder, file), all = shown(look.words + ' ' + look.fields.map((f) => f.value).join(' ')), gone = want.filter((x) => !there(x.n, all))
  if (want.length >= 3 && gone.length >= 2 && gone.length * 3 >= want.length) {
    const loose = look.fields.filter((f) => /^(?:range|number)$/.test(f.type) && (!f.set || !+f.value)).map((f) => f.id).filter(Boolean)
    out.push(`does not begin with the numbers of ${gone[0].file}: ${list(gone.map((x) => `${x.name} ${nice(x.n)}`))} ${gone.length > 1 ? 'stand' : 'stands'} nowhere on the page when it opens.${loose.length ? ` The fields ${list(loose, 8)} have no value of their own, so ${look.fields.some((f) => f.type === 'range' && !f.set) ? 'a slider stands in its middle and ' : ''}the script reads that instead. Give each of them its number in the page itself, on the slider and on the box beside it: value="${gone[0].n}"` : ' Put them in as the first values'}`)
  }
  // "Using the numbers here", and one of five stands nowhere: a share that changes the result was forgotten.
  else if (gone.length === 1 && want.length >= 3 && want.length <= 8 && /\b(?:us(?:e|es|ing)|with|from|based on)\b[^.!?\n]{0,20}\b(?:the|these|those|all|my)\b[^.!?\n]{0,12}\b(?:numbers?|metrics|figures|data|values|inputs)\b/i.test(asked)) out.push(`leaves out ${gone[0].name} ${nice(gone[0].n)} of ${gone[0].file}, although the request says to use the numbers of it and the others are there. Show it on the page, give it a field like the others, and use it in the results that depend on it`)
  return out
}
module.exports = { faults, lacks, given, shown }
