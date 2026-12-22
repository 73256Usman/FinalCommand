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
// Free exactly the space that is missing, at line ends, oldest results first. The model has not seen the
// newest results yet, so whatever is left out there is read separately and its findings stay.
async function squeeze(ms, { over, spill, digest, kept = new Map(), floor = 1300 }) {
  const seen = ms.findLastIndex((m) => m.role === 'assistant')
  const long = ms.flatMap((m, i) => (m.role === 'tool' && typeof m.content === 'string' && m.content.length > floor + 500 ? [i] : []))
  let need = Math.ceil(over * 3.2) + 200
  const before = need
  for (const i of long) {
    if (need <= 0) break
    const all = ms[i].content
    const known = kept.get(all)
    if (known) {
      ms[i] = { ...ms[i], content: known }
      need -= all.length - known.length
      continue
    }
    const fresh = i > seen
    // Leave room for the notice, and for the findings when there are any.
    const extra = fresh ? 900 : 200
    const cut = Math.min(all.length - floor, need + extra)
    let from = Math.floor((all.length - cut) * 0.7), to = from + cut
    const a = all.lastIndexOf('\n', from), b = all.indexOf('\n', to)
    if (a > from - 300 && a > 0) from = a
    if (b >= 0 && b < to + 300) to = b
    const gone = all.slice(from, to)
    const rows = [...gone.matchAll(/^(\d+): /gm)].map((m) => Number(m[1]))
    const isFile = rows.length > 1 && /^<path>/.test(all)
    const file = isFile ? '' : spill(all, 'overflow_tool')
    const found = fresh && digest ? await digest(gone) : ''
    const note =
      `\n[${isFile ? `Lines ${rows[0]}-${rows.at(-1)} are` : `${gone.length} characters are`} left out here to save space.` +
      (found ? ` This part was read separately. What it says about the request:\n${found}\n` : ' ') +
      (isFile ? `To see the exact text, read the same file with offset ${rows[0]} and limit ${Math.min(40, rows.at(-1) - rows[0] + 1)}.]` : file ? `The complete output is in ${file}.]` : ']')
    const content = all.slice(0, from).toWellFormed() + note + all.slice(to).toWellFormed()
    if (content.length >= all.length) continue
    kept.set(all, content)
    if (kept.size > 60) kept.delete(kept.keys().next().value)
    ms[i] = { ...ms[i], content }
    need -= all.length - content.length
  }
  return before - need
}
async function trim(ms, { target, measure, spill, internal = false, free }) {
  // Compaction ends with its own instruction, so the user's request is the one before it.
  const last = internal ? ms.length - 1 : ms.length
  const task = ms.slice(1, last).findLast(request)
  const swap = (next) => ms.splice(0, ms.length, ...next)
  let current = task
  // Results that the model has not seen yet stay whole for now.
  const unseen = internal ? ms.length - 1 : ms.findLastIndex((m) => m.role === 'assistant') + 1 || ms.length - 1
  swap(ms.map((m, i) => (i === 0 || i === ms.length - 1 || i >= unseen || m === task ? m : shorten(m, spill))))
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
  if (used > target && free) {
    await free(ms, used - target)
    used = await measure(ms)
  }
  if (used > target) {
    swap(ms.map((m) => (m.role === 'tool' ? shorten(m, spill) : m)))
    used = await measure(ms)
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
module.exports = { trim, squeeze, groups }
