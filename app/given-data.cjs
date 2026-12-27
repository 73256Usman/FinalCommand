'use strict'
// "Build a runway calculator using the numbers here": the request holds no numbers, and saas_metrics.json lies in the folder. The page was
// written with made-up values, and the file was never opened. Here the app notices that a request leans on data that it does not hold.
const fs = require('node:fs'), path = require('node:path')
const DATA = /\.(?:jsonl?|ndjson|csv|tsv|txt|md|ya?ml|xml|xls[xm]?|ods|docx?|pdf|db|sqlite3?|parquet)$/i, TEXT = /\.(?:jsonl?|ndjson|csv|tsv|txt|md|ya?ml|xml)$/i
// Files that belong to the tools of a project and hold nothing that a request means by "the data".
const TOOLING = /^(?:readme|license|licence|changelog|contributing|notice|package(?:-lock)?|tsconfig|jsconfig|composer|pnpm-lock|requirements|manifest|robots|claude|agents|cmakelists|docker-compose|mkdocs|pubspec)\b|^[._~]|\.(?:config|lock|schema|min)\./i
const THINGS = String.raw`(?:numbers?|figures|data|dataset|metrics|stats|statistics|values|amounts|results|records|entries|rows|inputs?|assumptions|measurements|readings|responses|scores|prices)`
const MEANS = new RegExp(String.raw`\b(?:the|these|those|this|my|our|all|provided|given|existing|attached)\s+(?:[\w-]+\s+){0,2}?${THINGS}\b(?=\s+(?:here|in (?:here|this|the|my|our)|provided|given|from|that|which|we|i|to|and)\b|\s*[.,;!?]|\s*$)`, 'i')
const USES = /\b(?:us(?:e|es|ing)|with|from|based on|based off|according to|out of|take|takes|taking|load|pull\w*|read|plot|chart|graph|visuali[sz]e|summari[sz]e|analy[sz]e)\b/i
// Data that comes from somewhere else, and requests that only speak of the word.
const AWAY = /\b(?:from|via|through|over|of) (?:an?|the|any|my|our|its|this|that|each|every)? ?(?:[\w-]+ )?(?:urls?|links?|web ?(?:site|page)s?|apis?|internet|web|endpoints?|servers?|users?|forms?|cameras?|sensors?|clipboard|databases?|feeds?)\b|\b(?:the|a) (?:word|term|name|title|label|letter)s? ["'“]?(?:data|numbers?|results?)\b|\b(?:enter|type|paste|upload|drop|choose|select)(?:s|ed|ing)?\b/i
const EARLIER = /\b(?:above|earlier|before|previous(?:ly)?|you (?:just )?(?:gave|made|said|wrote|found|calculated)|last (?:answer|message|time))\b/i
const MAKES = /\b(?:build|make|creat|generat|writ|design|draft|prepar|produc|calculat|plot|chart|graph|visuali[sz]|summari[sz]|analy[sz]|turn|convert|put|do|give|show|need|want)\w*\b/i
const COUNTS = /^\s*-?\s*(?:(?:st|nd|rd|th)\b|(?:days?|weeks?|months?|quarters?|years?|hours?|minutes?|mins?|seconds?|pages?|slides?|columns?|rows?|steps?|sections?|items?|charts?|cards?|sheets?|tabs?|words?|lines?|px|pt|times|levels?|sliders?|kpis?|d\b|bit))/i
const GENERIC = new Set('data file files report export final copy list test sample input output table sheet document book info new old draft version main index temp'.split(' '))
// How many values the request brings itself. "A 12 month chart with 3 cards" brings none.
const own = (ask) => [...ask.matchAll(/(?<![\w.])[$€£]?\d[\d.,]*%?/g)].filter((m) => !COUNTS.test(ask.slice(m.index + m[0].length)) && !/^(?:19|20)\d\d$/.test(m[0]) && !/\b(?:q|h|v|version|python|top|level)\s?$/i.test(ask.slice(0, m.index))).length

function files(folder) {
  const out = []
  for (const sub of ['', 'data', 'input', 'inputs', 'source', 'sources']) try {
    for (const e of fs.readdirSync(path.join(folder, sub), { withFileTypes: true })) if (e.isFile() && DATA.test(e.name) && !TOOLING.test(e.name)) out.push(sub ? `${sub}/${e.name}` : e.name)
  } catch {}
  return out
}
// The files that a request leans on without a name: { files, open, note } or null. known is the text of the chat so far, and talked says whether something was answered there.
function implied(ask, folder, known = '', talked = false) {
  const q = String(ask || '')
  if (!folder || q.length > 1500 || !MAKES.test(q) || EARLIER.test(q) || AWAY.test(q) || own(q) >= 2 || /\b(?:how (?:do|can|would|to)|what (?:would|if)|sample|example|dummy|fake|made[- ]up|placeholder|mock|random|invent\w*)\b/i.test(q)) return null
  const all = files(folder)
  if (!all.length || all.length > 40) return null
  const low = ' ' + q.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ') + ' '
  // "A chart of my expenses", and expenses_2026.csv is there.
  const words = (f) => path.basename(f).replace(/\.\w+$/, '').toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length >= 4 && !GENERIC.has(w))
  // Later in a chat "the results" are mostly those that stand there.
  const means = MEANS.test(q) && USES.test(q) && (!talked || /\bhere\b|\b(?:in|from) (?:this|the|my|our) (?:folder|project|directory|files?)\b/i.test(q))
  const named = all.filter((f) => words(f).some((w) => (means ? low.includes(` ${w} `) : w.length >= 5 && new RegExp(String.raw` (?:my|our|the|these|this) (?:\S+ ){0,2}${w} `, 'u').test(low))))
  const list = (named.length ? named : means ? all : []).filter((f) => !known.includes(path.basename(f)))
  if (!list.length || list.length > 12) return null
  const small = list.length === 1 && TEXT.test(list[0]) && (() => { try { return fs.statSync(path.join(folder, list[0])).size <= 24000 } catch { return false } })()
  return {
    files: list, open: small ? list[0] : undefined,
    note: list.length === 1
      ? `The request leans on data that it does not hold itself, and ${list[0]} lies in this project. Open it first and use its values exactly as they are. Make no value up. If it is not what the request means, say so.`
      : `The request leans on data that it does not hold itself. These files lie in this project: ${list.join(', ')}. Open the ones that it means first and use their values exactly as they are. Make no value up.`,
  }
}
module.exports = { implied, own, files }
