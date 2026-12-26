'use strict'
// Every file that a job made or changed stands as a card under its answer, whether the model names it or not.
// The chat page draws the cards by itself. It only has to be told which files there are, when the job ends.
const fs = require('node:fs'), path = require('node:path')
// What people open, in the order in which it stands under the answer. Programs and notes on the way to a result get no card.
const SAID = { xlsx: 'Excel', xlsm: 'Excel', csv: 'CSV', docx: 'Word', pptx: 'PowerPoint', pdf: 'PDF', html: 'Web page', htm: 'Web page', svg: 'Picture', png: 'Picture', jpg: 'Picture', jpeg: 'Picture', gif: 'Picture', webp: 'Picture' }
const kind = (file) => SAID[path.extname(file).slice(1).toLowerCase()]
const RANK = [/^(?!CSV|Picture)/, /^CSV/, /^Picture/]
// Folders of programs, the temp folder of Windows, and the files that Office keeps beside an open one.
const HIDDEN = /(?:^|[\\/])(?:\.|~\$|(?:node_modules|__pycache__|AppData[\\/]Local[\\/]Temp)[\\/])/i
const size = (bytes) => (bytes < 1000 ? `${bytes} bytes` : bytes < 1e6 ? `${Math.round(bytes / 1000)} KB` : `${(bytes / 1e6).toFixed(1)} MB`)
const jobs = new Map()

// A step is done: which files did it leave behind?
function step(chat, folder, name, input, said, call) {
  const job = jobs.get(chat) || jobs.set(chat, new Map()).get(chat)
  // A page that the browser saved as a PDF or a picture.
  const page = name === 'web_browser' && /^Saved (.+?) \([\d,]+ KB\) of /.exec(said)?.[1]
  for (const file of page ? [path.resolve(folder, page)] : require('./step-notes.cjs').results(name, input || {}, said, folder)) {
    const inside = path.relative(folder, file)
    if (kind(file) && !HIDDEN.test(/^\.\.|:/.test(inside) ? file : inside)) job.set(file.toLowerCase(), { file, call })
  }
}
// The job is over: the cards for what is still there.
function cards(chat) {
  const made = [...(jobs.get(chat)?.values() || [])], files = []
  jobs.delete(chat)
  for (const { file } of made) try { files.push({ path: file, description: `${kind(file)}, ${size(fs.statSync(file).size)}` }) } catch {}
  return files.length ? { callId: made[0].call, files: RANK.flatMap((r) => files.filter((f) => r.test(f.description))).slice(0, 24) } : null
}
function watch(ctx) {
  ctx.on('tools/result', (exec, result) => {
    if (!exec.agent || result.isError) return
    // What a helper makes belongs to the chat that sent it.
    try { step(require('./file-access.cjs').chatOf(exec, ctx), exec.agent.session.header?.cwd || process.cwd(), exec.name, exec.arguments, (result.content || []).map((p) => p.text || '').join('\n'), exec.callId) } catch {}
  })
  // A job that is stopped halfway has no such moment. What it left behind belongs to no later one.
  ctx.on('session/event', (session, event) => { if (event.type === 'turn/start') jobs.delete(session.id) })
  ctx.on('agent/turn-stopping', ({ agent, turn }) => {
    // An answer without cards is better than one that ends with an error.
    try {
      const found = cards(agent.session.id)
      if (found) agent.session.append('deliverables/presented', { turn, ...found })
    } catch {}
  })
}
module.exports = { step, cards, watch }
