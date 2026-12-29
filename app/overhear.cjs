'use strict'
// Passes the words of a streamed answer on while the chat gets them. Nothing in the stream is changed or held back.
// give({ text }) for words, give({ tool: name }) when the step calls a tool, and give({ end: true }) when it is over.
function overhear(res, give) {
  const write = res.write.bind(res), end = res.end.bind(res), utf8 = new TextDecoder()
  let open = '', done = false
  const tell = (x) => { try { give(x) } catch {} }
  const read = (chunk) => {
    if (done || chunk === undefined || chunk === null || typeof chunk === 'function') return
    open += typeof chunk === 'string' ? chunk : utf8.decode(chunk, { stream: true })
    const lines = open.split('\n')
    open = lines.pop()
    let text = ''
    for (const l of lines) {
      if (!l.startsWith('data:') || l.length < 9) continue
      let d
      try { d = JSON.parse(l.slice(5)).choices?.[0]?.delta } catch { continue }
      if (typeof d?.content === 'string') text += d.content
      if (d?.tool_calls?.length) { if (text) tell({ text }); text = ''; for (const c of d.tool_calls) if (c.function?.name) tell({ tool: c.function.name }) }
    }
    if (text) tell({ text })
  }
  const over = () => { if (!done) { done = true; tell({ end: true }) } }
  res.write = (chunk, ...more) => { read(chunk); return write(chunk, ...more) }
  res.end = (chunk, ...more) => { read(chunk); if (open) read('\n'); over(); return end(chunk, ...more) }
  res.on('close', over)
}
module.exports = { overhear }
