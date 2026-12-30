'use strict'
// Shows where the time of the last talks went: node docs/voice/Report.cjs [how many]
// It reads logs/voice.jsonl (times and the words that went to the chat, never sound) and the times of the model in logs/proxy-turns.jsonl.
const fs = require('node:fs'), path = require('node:path')
const read = (file) => { try { return fs.readFileSync(file, 'utf8').split('\n').flatMap((l) => { try { return l ? [JSON.parse(l)] : [] } catch { return [] } }) } catch { return [] } }
const mid = (list) => { const l = list.filter(Number.isFinite).sort((a, b) => a - b); return l.length ? l[l.length >> 1] : undefined }
const sec = (ms) => (Number.isFinite(ms) ? (ms / 1000).toFixed(1) + ' s' : '-')
const HOW = { name: 'by name', button: 'button', again: 'went on without the name', more: 'added while the app was at work' }
const END = { told: 'answered', stopped: 'stopped', 'talked over': 'you talked over the answer', 'called again': 'you called again before the answer', nothing: 'nothing was said', 'somebody else': 'another voice went on and on, not sent', empty: 'nothing was said', 'no request': 'a thank you or a stop, not sent', dropped: 'dropped', 'no chat': 'no chat took it', 'waits in line': 'waited behind another request', problem: 'the chat could not take it', closed: 'the voice was turned off' }
function report(talks, turns = [], most = 40) {
  const out = [], all = talks.slice(-most), asked = all.filter((x) => x.end !== 'name not sure' && x.end !== 'listening'), heard = asked.filter((x) => Number.isFinite(x.sound)), gap = (a, b) => (x) => x[b] - x[a]
  const unsure = all.filter((x) => x.end === 'name not sure')
  out.push(`${asked.length} talks, ${heard.length} of them with a spoken answer.`)
  if (heard.length) {
    out.push('', 'The middle one of all answers, counted from your last word:', ...[
      ['silence until it was sent', (x) => x.sent], ['into the chat', gap('sent', 'put')], ['until the model wrote its first word', gap('put', 'word')],
      ['until its first sentence was there', gap('word', 'sentence')], ['until the voice was heard', (x) => x.sound - (x.sentence ?? x.word ?? x.put)], ['all together', (x) => x.sound],
    ].map(([what, f]) => `  ${what.padEnd(38)}${sec(mid(heard.map(f)))}`))
  }
  const top = (key) => Math.max(0, ...asked.map((x) => x[key] || 0)), loud = mid(asked.map((x) => x.level)), whys = [...new Set(asked.map((x) => x.why).filter(Boolean))]
  out.push('', 'The microphone:', `  how loud you were                     ${loud === undefined ? '-' : `${loud} dB${loud < -45 ? ', that is very quiet' : ''}`}`, `  sound that never arrived, at most     ${sec(top('lost'))}`, `  listening was behind, at most         ${sec(top('behind'))}`, `  heard something like the name, unsure ${unsure.length} times`)
  const wide = all.filter((x) => x.end === 'listening'), silent = asked.filter((x) => x.end === 'nothing' && !x.sent)
  if (wide.length) out.push(`  while it waited for the name          ${wide.reduce((n, x) => n + x.minutes, 0)} minutes, somebody talked ${wide.reduce((n, x) => n + x.calls, 0)} times, ${sec(1000 * wide.reduce((n, x) => n + x.lost, 0))} of sound missing, loudest ${Math.max(...wide.map((x) => x.peak))} dB`)
  if (silent.length) out.push(`  opened, but heard no words            ${silent.length} times, loudest sound then ${Math.max(...silent.map((x) => x.peak ?? -100))} dB`)
  if (whys.length) out.push(`  the natural voice was not used        ${whys.join('; ')}`)
  for (const x of all) {
    const at = new Date(x.ts), when = at.toLocaleTimeString('en-US', { hour12: false })
    if (x.end === 'listening') continue
    if (x.end === 'name not sure') { out.push('', `${when}  heard something like the name, but was not sure (off by ${x.miss}${x.near ? ', the small detector heard it too' : ''})`); continue }
    out.push('', `${when}  ${HOW[x.how] || x.how}: ${END[x.end] || x.end}${x.joined ? `, ${x.joined + 1} parts became one request` : ''}`)
    if (x.text) out.push(`  "${x.text}"`)
    if (x.others) out.push(`  another voice was left out ${x.others.length} times`)
    if (x.pauses?.length) out.push('  pauses: ' + x.pauses.map((p) => `after ${p.words} words, waits ${p.wait} s${p.over === undefined ? '' : ` (sounds ${Math.round(p.over * 100)}% done)`}, decided in ${sec(p.took)}`).join('; '))
    if (x.sent !== undefined) out.push('  ' + ['sent', 'put', 'start', 'word', 'sentence', 'tell', 'sound'].filter((k) => x[k] !== undefined).map((k) => `${{ put: 'in the chat', start: 'model starts', word: 'first word', sentence: 'first sentence', tell: 'voice starts', sound: 'heard' }[k] || k} ${sec(x[k])}`).join(', '))
    if (x.of) out.push(`  told ${x.told} of the ${x.of} words on the screen${x.rest ? ', a part of them after the summary' : ''}`)
    // The steps of the model between sending and hearing.
    const from = at.getTime() + (x.talked || 0), steps = turns.filter((t) => { const end = Date.parse(t.ts); return t.kind === 'turn_step' && end >= from + (x.sent ?? Infinity) && end - t.durationMs <= from + (x.sound ?? x.sent ?? 0) + 200 })
    if (steps.length) out.push('  model: ' + steps.map((t) => `${t.mode} step ${sec(t.durationMs)}, read ${t.promptTokens - t.cachedTokens} new of ${t.promptTokens} tokens, wrote ${t.completionTokens}`).join('; '))
  }
  return out.join('\n') + '\n'
}
module.exports = { report }
if (require.main === module) {
  const logs = path.join(__dirname, '..', '..', 'logs'), talks = read(path.join(logs, 'voice.jsonl'))
  process.stdout.write(talks.length ? report(talks, read(path.join(logs, 'proxy-turns.jsonl')), Number(process.argv[2]) || 40) : 'No talk is written down yet. Talk to the app first.\n')
}
