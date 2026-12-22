'use strict'
// Last resort when a prompt does not fit. Remove old steps, never the request being worked on.
const text = (m) =>
  typeof m.content === 'string'
    ? m.content
    : (m.content || []).map((p) => (p.type === 'text' ? p.text : '')).join('\n')
const checkpoint = (m) => m.role === 'user' && /^\s*This is an automatically generated checkpoint/i.test(text(m))
const request = (m) => m.role === 'user' && !/^\s*</.test(text(m)) && !checkpoint(m)

// A tool call and its results leave together. Half of a pair is an invalid prompt.
function groups(ms) {
  const out = []
  for (const m of ms.slice(1)) {
    if (m.role === 'tool' && out.length) out.at(-1).push(m)
    else out.push([m])
  }
  return out
}
function shorten(m, spill) {
  if (typeof m.content !== 'string' || m.content.length <= 3000) return m
  const file = spill(m.content, 'overflow_msg')
  return {
    ...m,
    content:
      m.content.slice(0, 1200) +
      `\n[... omitted ${m.content.length - 1800} chars; full text at: ${file || 'disk'} ...]\n` +
      m.content.slice(-600),
  }
}
async function trim(ms, { target, measure, spill, internal = false }) {
  // Compaction ends with its own instruction, so the user's request is the one before it.
  const last = internal ? ms.length - 1 : ms.length
  const task = ms.slice(1, last).findLast(request)
  const swap = (next) => ms.splice(0, ms.length, ...next)
  let current = task
  swap(ms.map((m, i) => (i === 0 || i === ms.length - 1 || m === task ? m : shorten(m, spill))))
  let used = await measure(ms)

  if (used > target) {
    const all = groups(ms)
    // Keep the newest steps, at least four messages.
    let tail = all.length,
      kept = 0
    while (tail > 0 && kept < 4) kept += all[--tail].length
    const old = all.slice(0, tail).filter((g) => g[0] !== task)
    // An earlier checkpoint summarizes everything before it. Let it go last.
    const order = [...old.filter((g) => !checkpoint(g[0])), ...old.filter((g) => checkpoint(g[0]))]
    const notice = {
      role: 'user',
      content:
        '<system-reminder>Older steps were removed to fit the context window. The request above is still active. Check files on disk before repeating a step.</system-reminder>',
    }
    const removed = new Set()
    while (used > target && order.length) {
      removed.add(order.shift())
      const next = [ms[0]]
      let noted = !task
      for (const g of all) {
        if (removed.has(g)) continue
        next.push(...g)
        if (g[0] === task) {
          next.push(notice)
          noted = true
        }
      }
      if (!noted) next.push(notice)
      swap(next)
      used = await measure(ms)
    }
  }
  // The request itself is shortened only when nothing else is left to remove.
  if (used > target && current && ms.at(-1) !== current) {
    const at = ms.indexOf(current)
    const short = shorten(current, spill)
    if (short !== current) {
      ms[at] = short
      used = await measure(ms)
    }
  }
  return used
}
module.exports = { trim, groups }
