'use strict'
const fs = require('node:fs')
const path = require('node:path')
// What the model reads back about files. Weak models copy whatever they see, so file
// text is shown exactly as it is stored, and changes are reported with the real result.
const text = (m) =>
  typeof m?.content === 'string' ? m.content
  : Array.isArray(m?.content) && m.content[0]?.type === 'text' ? m.content[0].text
  : undefined
const VIEW = /^(<path>[^<>\r\n]+<\/path>)\s*<type>file<\/type>\s*<content>\r?\n([\s\S]*?)\r?\n\r?\n(\([^\r\n]*\))\s*<\/content>([\s\S]*)$/

// "12: some text" on every line, counting up without a gap.
function numbered(rows) {
  let n, seen = false
  for (const row of rows) {
    // Lines that were left out to save space.
    if (/^\[(?:Lines \d+-\d+ are left out here|\.\.\. omitted )/.test(row)) { n = undefined; seen = true; continue }
    const at = /^(\d+): /.exec(row)
    if (!at && seen && n === undefined) continue
    if (!at || (n !== undefined && Number(at[1]) !== n + 1)) return false
    n = Number(at[1])
  }
  return n !== undefined
}
function plain(value) {
  const m = VIEW.exec(value)
  if (!m) return value
  const rows = m[2].split(/\r?\n/)
  if (!numbered(rows)) return value
  const first = /^\d+/.exec(rows[0])[0]
  const last = /^\d+/.exec(rows.at(-1))[0]
  const more = /Use offset=\d+ to continue/.exec(m[3])
  const total = /(?:of|total) (\d+)/.exec(m[3])
  const range = `Lines ${first} to ${last}${total ? ' of ' + total[1] : ''}.${more ? ' ' + more[0] + '.' : ''}`
  return `${m[1]}\n<content>\n${rows.map((r) => r.replace(/^\d+: /, '')).join('\n')}\n</content>\n${range}${m[4]}`
}
// The app keeps the numbered originals for its own checks. Only the outgoing copy changes.
// The same call failed the same way again. Without a clear word a small model runs it a fifth time.
const ROW = String.raw`"(?:[^"\\]|\\.)*"`, CHANGES = new RegExp(`"fileChanges":\\s*\\[\\s*(?:${ROW}(?:\\s*,\\s*${ROW})*)?\\s*\\]`)
// A script that saved nothing but files that stayed as they were. A file that was moved beside them is a change.
const SAVED = String.raw`"saved (?:[^"\\]|\\.)*?, but NOTHING in it is different(?:[^"\\]|\\.)*"`, IDLE = new RegExp(`"fileChanges":\\s*\\[\\s*${SAVED}(?:\\s*,\\s*${SAVED})*\\s*\\]`)
// Another time limit does not make another script. Only one that ran out of time may do better with more of it.
const limitOf = (f) => Math.max(1000, Math.min(120000, Number(args(f).timeoutMs) || 30000))
const longer = (slow, f) => { const now = limitOf(f); return now > slow && (now >= slow * 1.5 || now === 120000) }
function keyOf(f) {
  if (f.name !== 'run_python') return f.name + f.arguments
  const { timeoutMs, ...rest } = args(f)
  return timeoutMs === undefined ? f.name + f.arguments : f.name + JSON.stringify(rest)
}
// How long the tests took and where an object lay in memory is no news. A time that the script itself measured is.
const TIMES = /(Ran \d+ tests? in |\d+ (?:passed|failed|skipped|errors?|warnings?|deselected|xfailed|xpassed)\b[^\r\n"\\]{0,120} in )[\d.]+s/g
// A warning names the file that the script ran from, and the app gives that file a new name each time (issue 414).
const steady = (value) => value.replace(TIMES, '$1#s').replace(/\bat 0x[0-9a-f]+/gi, 'at #').replace(/\brun-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.py\b/gi, 'run-#.py')
// The result of a step without what is another one each time. The first run makes a file, the next ones change it.
const settled = (value, as = steady) => as(value).replace(/\\?"(?:durationMs|elapsed\w*)\\?":\s*[\d.]+/g, '').replace(/"(?:created|changed) (?=[^"]*")/g, '"wrote ')
const LOST = /^\s*(?:<[a-z_]+>)?\s*Error: old_string\b/
function repeats(messages, state) {
  const calls = new Map(messages.flatMap((m) => m.tool_calls || []).map((c) => [c.id, c.function]))
  const seen = new Map()
  const errors = new Map()
  const found = new Map()
  const went = new Map()
  const several = waits(messages)
  const edits = new Map(), scripts = new Map(), failures = new Map(), crashes = new Map(), lifted = new Map(), fails = new Map(), log = []
  // After a change to a file the same step is a new test, whether it failed or went well before.
  const changed = (own) => { for (const map of [seen, errors, went, crashes]) for (const k of map.keys()) if (k !== own) map.delete(k) }
  // A script that wrote a file and then crashed has not solved anything. Only a step that failed because of that very file is a new test now.
  const half = (own, value) => {
    const files = wrote(value)
    for (const k of went.keys()) if (k !== own) went.delete(k)
    for (const k of seen.keys()) if (k !== own && files.some((x) => failures.get(k)?.includes(x))) seen.delete(k)
  }
  for (const m of messages) {
    if (m.role === 'user' && !/^\s*</.test(text(m) || '')) { for (const map of [seen, errors, went, edits, scripts, failures, crashes, lifted, fails]) map.clear(); log.length = 0 }
    const f = m.role === 'tool' && calls.get(m.tool_call_id)
    if (!f) continue
    const value = text(m) || ''
    const bad = BAD.test(value)
    // A script that saved the same file as it was changed nothing.
    const idle = !bad && IDLE.test(value)
    if (/"fileChanges":\s*\["/.test(value)) { if (bad) half(keyOf(f), value); else if (!idle) changed(keyOf(f)); log.push(shape(keyOf(f))) }
    // Every other step that is more than a look may have changed what a script reads or what stands in a file. An undo, a command and a download say nothing about it.
    if ((!bad || /^(?:pwsh|bash)$/.test(f.name)) && !/^(?:run_python|read|glob|grep|research_web|web_fetch|more_tools|todo\w*|ask_\w+)$/.test(f.name) && !(/^(?:pwsh|bash)$/.test(f.name) && require('./harmless.cjs').glances(code(f.arguments)))) {
      for (const w of went.values()) w.idle = false, w.row = 0
      for (const k of seen.keys()) if (/^(?:write|edit)\{/.test(k)) seen.delete(k)
    }
    // "The file has not been read" is no obstacle any more once it was.
    if (!bad && f.name === 'read') for (const k of seen.keys()) if (/^(?:write|edit)\{/.test(k) && !LOST.test(failures.get(k) || '')) seen.delete(k)
    if (!bad) {
      // A step that went well and still brings nothing new.
      if (/^(?:write|edit|str_replace\w*|apply_patch)$/.test(f.name)) {
        changed()
        const times = (edits.get(f.arguments) || 0) + 1
        edits.set(f.arguments, times)
        log.push(shape(f.name + f.arguments))
        if (f.name === 'edit' && times > 1) found.set(m, `\n\nThis very change was already made before and taken back since (${times} times now). Going back and forth between two versions solves nothing: the cause lies in another place, so look for it there.`)
      }
      if (!/^(?:run_python|pwsh|bash)$/.test(f.name)) {
        // Which scripts wrote this file before it was corrected by hand.
        if (/^(?:write|edit)$/.test(f.name)) for (const s of scripts.values()) if (s.files.some((x) => f.arguments.includes(x))) s.hand = s.files.find((x) => f.arguments.includes(x))
        continue
      }
      // A command that did something, such as a copy or an installation, says nothing about files. What failed before it may work now, but not for ever.
      if (f.name !== 'run_python' && !require('./harmless.cjs').glances(code(f.arguments))) {
        // It may have changed the program that is tested, so the same tests are a new step.
        for (const [k, w] of went) if (w.tests) went.delete(k)
        for (const k of seen.keys()) if (k !== f.name + f.arguments && (lifted.get(k) || 0) < 2) { seen.delete(k); lifted.set(k, (lifted.get(k) || 0) + 1) }
      }
      const files = wrote(value)
      if (files.length) {
        const old = scripts.get(f.arguments)
        if (old?.hand && files.includes(old.hand)) found.set(m, `\n\nThis script already wrote ${old.hand} before, and you corrected that file by hand afterwards. Your correction is gone now, because the script wrote the old values again. Put the correction into the script itself, or make it once more and do not run this script again.`)
        scripts.set(f.arguments, { files, hand: '' })
        if (old?.hand && found.has(m)) continue
      }
      const key = keyOf(f), said = settled(value, several ? String : steady)
      const last = went.get(key), rest = said.replace(CHANGES, '')
      // The first run says "created" with what is in the file, and the next one that nothing in it is different: that is the same result.
      if (last && (last.said === said || (idle && last.rest === rest))) {
        last.idle = idle
        last.times++
        last.row++
        found.set(m, `\n\nThis is the same step as before, letter for letter, with the same result (${last.times} times now). It will never give another one. ${last.times > 2 ? 'Change the approach now: another tool, a simpler script, or go on with the next part of the request.' : 'If something is missing in the result, the step itself has to be written differently.'}`)
      } else went.set(key, { said, rest, times: 1, row: 1, tests: said.includes(' in #s') })
      continue
    }
    const key = keyOf(f), slow = /"timedOut":\s*true/.test(value)
    const last = seen.has(key) ? fails.get(key) : undefined, said = steady(value).replace(/\\?"durationMs\\?":\s*[\d.]+/g, '')
    const times = longer(last?.slow, f) ? 1 : (seen.get(key) || 0) + 1
    seen.set(key, times)
    failures.set(key, value)
    fails.set(key, { said, slow: slow ? limitOf(f) : undefined, times: last?.said === said ? last.times + 1 : 1 })
    if (times > 1) found.set(m, `\n\nThis is the same call as before, letter for letter, and it failed again (${times} times now). No file was changed in between, so running it once more cannot work. Read the error, name the wrong value, and write the step in a different way.`)
    else {
      const same = sameError(f, value, errors, crashes)
      if (same) found.set(m, same)
    }
  }
  if (state) Object.assign(state, { went, seen, failures, fails, crashes, log })
  return found
}
// Would this step only bring what it brought before? One failure of a script, two of a command, two identical results of a script with nothing but looks
// in between, or three of any other step are enough.
// A step that waits for something may well give another result later.
const stuck = (messages, call) => !!why(messages, call)
// The reason in words for the model, or an empty string.
const SAME = 'That exact step already ran, and nothing has changed since, so it would bring the same result. Read that result above, then write the step in a different way, use another tool, or go on with the next part of the request.'
const WELL = 'That exact step already ran more than once and went well, and nothing has changed since, so it would bring the same result. Use that result now: go on with the next part of the request, or write the answer.'
const UNFOUND = 'That exact edit was already refused, and the file has not changed since, so it would be refused again. The text in old_string does not stand in this file like that. Read the file and copy the lines from it, or go on without this change if the text belongs to a script that you only ran.'
const SEVERAL = 'That exact edit was already refused, and the file has not changed since, so it would be refused again. The text in old_string stands in this file more than once. Take the lines around it into old_string as well, so that only one place fits, or set replace_all to true to change every place.'
const DONE = 'That exact script already wrote its file, and the last time nothing in the file was different any more. The file is saved. Do not run the script again. If something is still wrong or missing in the file, write a different step for it, otherwise finish with the answer.'
function why(messages, call) {
  const f = call?.function
  if (f?.name === 'web_browser') return seen(messages, f) ? SAME : ''
  if (!f || LIVE.test(f.name)) return ''
  if (!/^(?:run_python|pwsh|bash|write|edit)$/.test(f.name)) return known(messages, f)
  const state = {}, key = keyOf(f)
  repeats(messages, state)
  if (/\*\.bak/.test(shape(key)) && state.log.length > 1 && state.log.slice(-2).every((k) => k === shape(key))) return 'A kept copy was already put back twice in a row, and each time the app only keeps one more copy of what was there before. Do not copy any of them again. Read the file as it is now, and change only what is still missing in it with the edit tool.'
  if (circle(state.log, shape(key))) return 'This step and the ones after it have already taken turns with each other: one takes back what the other one does, so the files only go back and forth. Do not run any of them again. Look at the file as it is now, decide which version is right, and change only what is still missing in it.'
  // The text was not found, or stands there more than once. The file is still the same, so the same letters fail again.
  if (/^(?:write|edit)$/.test(f.name) && state.seen.get(key)) {
    const said = state.failures.get(key) || ''
    if (LOST.test(said)) return /\bmatched \d+|\btimes\b|more than one|unique/i.test(said) ? SEVERAL : UNFOUND
    if (state.seen.get(key) >= 3) return SAME
  }
  if (state.went.get(key)?.idle && !waits(messages) && !/\b(?:sleep|poll|retry|random|urlopen|requests|fetch|download\w*)\b/i.test(f.arguments)) return DONE
  if (/^(?:write|edit)$/.test(f.name)) return ''
  // It ran out of time and gets more of it now.
  const failed = state.seen.has(key) ? state.fails.get(key) : undefined
  if (longer(failed?.slow, f)) return ''
  // A script that goes by the clock or by chance may get another answer later too. The same result again and again shows that it does not.
  if (waiting(f)) return ''
  if (/\b(?:random|now|today)\b/i.test(does(f))) return waits(messages) ? '' : (state.went.get(key)?.times || 0) >= 3 ? WELL : failed?.times >= 2 ? SAME : ''
  const good = state.went.get(key)
  if (good && (good.times >= 3 || (f.name === 'run_python' && good.row >= 2 && !waits(messages)))) return WELL
  if ((state.seen.get(key) || 0) >= (f.name === 'run_python' ? 1 : 2)) return SAME
  // Not the same letters, but the line that failed three times with one error is still in it, and next to nothing else is new.
  for (const c of state.crashes.values()) if (c.times >= 3 && c.at && code(f.arguments).includes(c.at) && alike(code(f.arguments), code(c.script)) >= 0.9)
    return `This script is almost the same as the last ones, and it still has the line that failed ${c.times} times with ${c.why.slice(0, 160)}:\n${c.at.slice(0, 200)}\nIt would fail there again. First look at the values that this line gets with a short script, or do this part in another way. Leave out the parts that are already done.`
  return ''
}
// A word in a comment of a script does nothing at all.
const does = (f) => (f.name === 'run_python' ? code(f.arguments).replace(/^[ \t]*#.*$/gm, '') : String(f.arguments))
// Whoever waits for something may get another answer later.
const waiting = (f) => /\b(?:sleep|wait|poll|watch|retry|urlopen|requests|fetch|https?:)\b/i.test(does(f))
// Did this very step go well the last time? Then nobody is told that it failed.
function fine(messages, call) {
  const calls = new Map(messages.flatMap((m) => m.tool_calls || []).map((c) => [c.id, c.function])), key = keyOf(call.function)
  const last = messages.findLast((m) => m.role === 'tool' && calls.has(m.tool_call_id) && keyOf(calls.get(m.tool_call_id)) === key)
  return !!last && !BAD.test(text(last) || '')
}
const BAD = /"exitCode":\s*-?[1-9]|"timedOut":\s*true|\bexit(?:ed with)? code:? -?[1-9]|^\s*(?:<[a-z_]+>)?\s*Error\b/i
const wrote = (value) => [...value.matchAll(/"(?:created|changed) ([^"\\(]+?)(?: \([^"]*)?"/g)].map((x) => x[1].split(/[\\/]/).at(-1)).filter((x) => x.length > 3)
const code = (args) => { try { const a = JSON.parse(args); return String(a.code ?? a.command ?? args) } catch { return String(args) } }
// How many lines two scripts have in common.
function alike(a, b) {
  const lines = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean), one = lines(a), two = new Set(lines(b))
  return one.length ? one.filter((x) => two.has(x)).length / Math.max(one.length, two.size) : 0
}
// Each time a kept copy is put back, the app keeps the file from before under one more name. For a circle they are all the same step.
const shape = (key) => key.replace(/[0-9a-f]{32}(?=\.bak)/gi, '*')
// A, B, A, B and now A again, with nothing new in between.
function circle(log, key) {
  const last = log.lastIndexOf(key), first = log.indexOf(key), after = log.slice(last + 1)
  return last > first && after.length > 0 && after.every((k) => log.indexOf(k) < last)
}
// A blocked step that the model insists on may run one more time. The same step gets that chance once in a turn, and no more than three
// steps get it in a row, or a script that crashes runs again and again after it was stopped.
function once(turn, call, messages) {
  if (!turn) return true
  // A file that stands there is not made once more either. A call that only ever failed keeps its chance.
  if (saves(call.function) || (builds(call.function) && (!messages || remade(messages, call.function)))) return false
  const given = (turn.givenAgain ??= new Map()), key = keyOf(call.function), now = turn.ids?.size || 0
  if (given.has(key) || [...given.values()].filter((at) => now - at < 12).length >= 3) return false
  given.set(key, now)
  return true
}
// A page that was checked or loaded twice with the same result says it a third time too. Only looks may lie in between:
// an edit, a click, a command or a wait can have changed the page.
const LOOKS = /^(?:read|read_image|grep|glob|repo_map|todo_write)$/, VIEWS = /"action"\s*:\s*"(?:check|reload|errors|read|find|hover|scroll|screenshot|tabs)"/
function seen(messages, f) {
  if (!/"action"\s*:\s*"(?:check|reload)"/.test(f.arguments)) return false
  // "Refresh it until there are tickets", "reload it five times".
  if (waits(messages)) return false
  const calls = new Map(messages.flatMap((m) => m.tool_calls || []).map((c) => [c.id, c.function])), same = []
  const what = (g) => { try { const { action, url, ...more } = JSON.parse(g.arguments); return [action + JSON.stringify(more), url || ''] } catch { return [g.arguments, ''] } }, [step, page] = what(f)
  for (const m of [...messages].reverse()) {
    if (m.role === 'user' && !/^\s*</.test(text(m) || '')) break
    const g = m.role === 'tool' && calls.get(m.tool_call_id)
    if (!g) continue
    if (g.name === f.name && what(g)[0] === step && (!page || what(g)[1] === page)) same.push(text(m))
    else if (!LOOKS.test(g.name) && !(g.name === f.name && VIEWS.test(g.arguments)) && !(/^(?:write|edit)$/.test(g.name) && /^\s*(?:<[a-z_]+>)?\s*Error\b/.test(text(m) || ''))) break
  }
  if (!same[0] || /^The page (?:did not load|has not finished loading)/m.test(same[0])) return false
  // A check that ran through loads the page anew and presses every button. Without a change it says the same again.
  if (/"action"\s*:\s*"check"/.test(f.arguments) && /^(?:- )?No errors while loading\.$/m.test(same[0])) return true
  // A server that is still starting answers the next time.
  return same.length > 1 && same[0] === same[1]
}
// "Keep refreshing until there are tickets": then the same look is what the person wants.
const asked = (messages) => text(messages.findLast((m) => m.role === 'user' && !/^\s*</.test(text(m) || ''))) || ''
function waits(messages) {
  const ask = asked(messages)
  return /\b(?:until|till|wait (?:for|till|until)|watch|monitor|keep (?:\w+ )?(?:refresh|reload|check|look|try)\w*|every (?:\w+ )?(?:second|minute|hour)s?|(?:\d+|two|three|four|five|ten|few|several|many) times|sometimes|as soon as|(?:tell|let) me (?:know )?(?:when|once)|(?:when|once)\b[^.!?\n]{0,40}\b(?:done|green|finished|ready|complete\w*|pass(?:es|ed)?|succeed\w*|approved|merged|through|over|up|back|online)|(?:notify|ping|alert) me|poll\w*|again and again|(?:again in|wait) \w+(?: (?:second|minute|hour)s?)?|keep an eye)\b|(?<!\p{L})(?:bis|warte|sobald|mehrmals|immer wieder|\d+ ?mal|(?:sag|gib|melde?)\b[^.!?\n]{0,30}\bwenn)(?!\p{L})/iu.test(ask)
}
// The same file, the same search or the same page once more in one turn. What it said still stands in the chat, so reading it again only costs
// time and room. A site that turns away automatic reading does so for its other pages too.
const args = (f) => { try { return JSON.parse(f.arguments) || {} } catch { return {} } }
const page = (f) => (f.name === 'web_fetch' || args(f).action === 'fetch_url') && typeof args(f).url === 'string' ? args(f).url.trim().replace(/^https?:\/\/(?:www\.)?/i, '').replace(/#.*$/, '').replace(/\/$/, '') : ''
const host = (p) => p.split(/[/?]/)[0].toLowerCase()
// What lies behind these tools changes by itself or with each call: the same click, question or undo once more is a step of its own, and a job or a helper
// goes on working. What the tools of the person's own connections (mcp__) do is not known here.
// The app's own text helpers (mcp__lab__) only work out something from the text they are given: the same text always gives the same result.
const PURE = /^mcp__lab__\w+$/
const LIVE = /^(?:run_app|desktop_ide|control_app|open_browser|workspace_undo|ask_user_question|exit_plan_mode|send_message|wait_agent|list_agents|subagent\w*|job_\w+|mcp__(?!lab__).+)$/
// The same entry a second time is a copy of the first one, and each one asks the person again.
const act = (f) => String(args(f).action || '').trim()
// Another call of the same tool in between may have changed what this one shows, unless it only looked as well.
const glance = (f) => !act(f) || /^(?:extract_doc|auth_status|(?:repo|pr|issue)_(?:list|view)|status|diff|log|list|search)$/i.test(act(f))
const saves = (f) => /^(?:memory_save|compose_email|case_record|save_reference)$/.test(f.name) || (f.name === 'engagement_findings' && /^(?:add|create|new|log|save)$/i.test(act(f)))
// A deck, a workbook, a document: all that is in it comes from the call and the files that the call names, so the same call makes the same file again.
// Seen with five slides that were asked for: the same two were built four times, because the first result reads differently from the next ones (issue 410).
// A PDF that is changed in its own place is another one afterwards: turned twice, it stands on its head.
const named = (x) => String(x ?? '').split(/[\\/]/).at(-1).trim().toLowerCase()
function builds(f) {
  if (f?.name !== 'doc_analytics') return ''
  const { meant, output } = require('./pro-workbench.cjs'), a = args(f), kind = meant(a)
  if (!/^(?:build_slides|build_spreadsheet|convert_doc|change_pdf|compare_files)$/.test(kind)) return ''
  return kind === 'change_pdf' && named(output(a)) === named(a.file ?? a.file_path ?? a.inputPath ?? a.input ?? a.source) ? '' : kind
}
// The names of the files that such a result speaks of. An error names none.
function madeIn(value) {
  if (/^\s*(?:<[a-z_]+>)?\s*(?:Error\b|\{"error")/.test(value)) return []
  const said = /"(?:created|converted)":\s*("(?:[^"\\]|\\.)+"|\[(?:\s*"(?:[^"\\]|\\.)+",?)+\s*\])/.exec(value)?.[1]
  try { return [JSON.parse(said || '[]')].flat() } catch { return [] }
}
// Steps that only show something.
const SHOWS = /^(?:read_document|inspect_table|data_profile|log_profile|file_identity|code_symbols|find_reference|search_sources|memory_search|this_pc|check_python|more_tools)$/
// What the same call said when it made its file, if nothing since can have changed that file or what goes into it. Otherwise an empty string.
function remade(messages, f) {
  const kind = builds(f)
  if (!kind) return ''
  const calls = new Map(messages.flatMap((m) => m.tool_calls || []).map((c) => [c.id, c.function]))
  // Another time limit does not make another file.
  const plain = (g) => JSON.stringify(Object.entries(args(g)).filter(([k]) => k !== 'timeoutMs').sort(([x], [y]) => (x < y ? -1 : 1))), own = plain(f)
  // The slides and the sheets stand in the call itself. A report that is written in between has nothing to do with them, a picture on a slide has.
  const files = /^build_/.test(kind) && [...new Set((f.arguments.match(/[\p{L}\p{N}_()-]+\.[a-z]\w{1,4}\b/giu) || []).map((x) => x.toLowerCase()))]
  for (const m of [...messages].reverse()) {
    if (m.role === 'user' && !/^\s*</.test(text(m) || '')) break
    const g = m.role === 'tool' && calls.get(m.tool_call_id), value = require('./project-evidence.cjs').before.get(m) ?? (text(m) || '')
    if (!g) continue
    if (g.name === f.name && plain(g) === own) return madeIn(value).length ? value : ''
    // While a script waits, another program may go on with the file that is converted.
    if (!files && /\bsleep\b/i.test(g.arguments || '')) break
    if (PURE.test(g.name) || SHOWS.test(g.name) || looked(f, g, value)) continue
    // Another deck that was turned down has not taken the place of this one.
    if (builds(g) && /^\s*(?:Error\b|\{"error")/.test(value)) continue
    if (/^(?:pwsh|bash)$/.test(g.name) && require('./harmless.cjs').glances(code(g.arguments))) continue
    if (files?.length && /^(?:write|edit|run_python|doc_analytics)$/.test(g.name) && !/"and \d+ more"/.test(value) && !files.some((x) => (g.arguments + value).toLowerCase().includes(x))) continue
    break
  }
  return ''
}
// The reason in words. What the result said is still missing is told once more, because the same content cannot bring it.
function madeBefore(value) {
  let got = {}
  try { got = JSON.parse(value) || {} } catch {}
  const names = madeIn(value).map((x) => String(x).split(/[\\/]/).at(-1)), open = [got.missing, got.same, got.lost].filter((x) => typeof x === 'string' && x).join(' ')
  return `This exact call already made ${names.slice(0, 3).join(', ')}, and nothing that goes into it has changed since, so it was not done a second time. ` + (open
    ? `Its result said: "${open.slice(0, 500)}" The same content cannot change that. Send the call with all of the content that the request wants, the part that is missing too, or go on and say in the answer what is missing.`
    : 'The file is saved. Go on with the next part of the request, or write the answer.')
}
// The model insists on a file that stands there. It gets to see the file instead, once for each call, and the job goes on from there.
function standing(turn, messages, call) {
  const files = turn && call?.function ? madeIn(remade(messages, call.function)) : [], shown = files.length === 1 && (turn.shownAgain ??= new Set()), key = shown && keyOf(call.function)
  // A place outside the project would have to be allowed first.
  if (!shown || shown.has(key) || path.isAbsolute(files[0]) || /^[A-Za-z]:|^\.\.(?:[\\/]|$)/.test(files[0])) return ''
  shown.add(key)
  return files[0]
}
const refused = (value) => Number(/^Fetched \S+ \(HTTP ([45]\d\d)\)/.exec(value)?.[1] || /^\s*\{[^{}]{0,400}?"status":\s*([45]\d\d)\b/.exec(value)?.[1] || (/\bHTTP (4\d\d|5\d\d)\b/.exec(value.slice(0, 300))?.[1])) || 0
// A step after which files and entries are as they were before it. "f" is the tool whose next call is looked at.
const looked = (f, g, value) => (g.name === f.name && glance(g)) || LOOKS.test(g.name) || /^(?:research_web|web_fetch)$/.test(g.name) || (/^(?:write|edit)$/.test(g.name) && /^\s*(?:<[a-z_]+>)?\s*Error\b/.test(value)) || (g.name === 'run_python' && !/"fileChanges"/.test(value))
function known(messages, f) {
  const before = remade(messages, f)
  if (before) return madeBefore(before)
  const save = saves(f), pure = PURE.test(f.name)
  if (save || pure ? /\b(?:twice|(?:\d+|two|three|four|five|ten|few|several) times)\b/i.test(asked(messages)) : waits(messages)) return ''
  const calls = new Map(messages.flatMap((m) => m.tool_calls || []).map((c) => [c.id, c.function])), own = page(f), same = [], turned = new Set(), web = /^(?:research_web|web_fetch)$/.test(f.name)
  // 'open' and 'OPEN' are two questions for a table or a search in files, and for the web they are one.
  const plain = (g) => { const s = JSON.stringify(Object.entries(args(g)).sort(([x], [y]) => (x < y ? -1 : 1))); return web ? s.toLowerCase().replace(/\s+/g, ' ') : s }
  const file = (g) => [String(args(g).file_path || '').replaceAll('\\', '/').replace(/^\.\//, '').toLowerCase(), args(g).offset || 0, args(g).limit || 0, args(g).pages || '']
  const equal = (g) => {
    if (f.name !== 'read') return own ? page(g) === own : g.name === f.name && plain(g) === plain(f)
    if (g.name !== 'read') return false
    const [x, ...one] = file(f), [y, ...two] = file(g)
    return !!x && (x === y || x.endsWith('/' + y) || y.endsWith('/' + x)) && String(one) === String(two)
  }
  let open = false
  for (const m of [...messages].reverse()) {
    if (m.role === 'user' && !/^\s*</.test(text(m) || '')) break
    const g = m.role === 'tool' && calls.get(m.tool_call_id), value = require('./project-evidence.cjs').before.get(m) ?? (text(m) || '')
    if (!g) continue
    if (equal(g)) same.push(value)
    // No file, command or pause in between changes what a text helper says, and a text helper changes nothing for the others.
    else if (pure || PURE.test(g.name)) continue
    // After a pause the next look is a new one.
    else if (!save && /\bsleep\b/i.test(g.arguments || '')) break
    // Only a change of the entries themselves makes room for the same one again: one was taken out, or the note of this name got another text.
    else if (save) { if (/^(?:delete|remove|update|clear|undo\w*)$/i.test(act(g)) || (g.name === f.name && args(f).key && args(g).key === args(f).key)) break }
    else if (!web && !looked(f, g, value)) break
    if (own && page(g) && host(page(g)) === host(own)) { if (/^(?:401|403|429|451|503)$/.test(refused(value))) turned.add(page(g)); else if (!refused(value) && !/^\s*(?:\{"error"|Error\b)/.test(value)) open = true }
  }
  if (f.name === 'read') return same.length > 1 && same[0] === same[1] ? 'You read this same part of the file twice in this turn, and nothing changed it since. Its text stands above. Go on with what you know from it, read another part with offset, or answer.' : ''
  if (save && same.length && !BAD.test(same[0]) && !/^\s*\{"error"/.test(same[0])) return 'The same step above already did exactly this, so it was not done a second time. Go on with the next part of the request, or write the answer.'
  // How long it took is no news.
  if (!web) return same.length > 1 && settled(same[0]) === settled(same[1]) ? SAME : ''
  const else1 = 'Answer from the search results and pages that you already have, look for another source with research_web(action="web_search"), or say plainly what could not be read.'
  if (own && !open && turned.size > 1) return `${host(own)} turns away automatic reading: ${turned.size} of its pages were refused in this turn, and the next one would be too. ${else1}`
  if (!same.length) return ''
  const code = own ? refused(same[0]) : 0, error = /^\s*(?:\{"error"|Error\b)/.test(same[0])
  if (own && code && ![408, 425, 429, 500, 502, 503, 504].includes(code)) return `This page was already asked for in this turn, and the site answered with error ${code}. It will not give another answer now. ${else1}`
  if (own && !code && !error) return `This page was already read in this turn, and its text stands above. Reading it again brings the same text. ${else1}`
  return same.length > 1 ? `This was already asked twice in this turn with the same result. ${own ? '' : 'Search with other words if something is still missing. '}${else1}` : ''
}
// Other lines of the script were changed, but not the one that fails.
function sameError(f, value, errors, crashes) {
  if (!/^(?:run_python|pwsh|bash)$/.test(f.name)) return ''
  const plainText = value.replace(/\\r|\r/g, '').replace(/\\n/g, '\n').replace(/\\"/g, '"')
  // Libraries put their name before it: fpdf.errors.FPDFException.
  const why = plainText.match(/^[\w.]*(?:Error|Exception|Warning)\b.*$/gm)?.at(-1)?.trim()
  if (!why) return ''
  // The last line of code in the report that is not part of a library.
  const at = [...plainText.matchAll(/File "([^"]+)", line \d+.*\n\s+(\S.*)/g)].filter((x) => !/site-packages|[\\/]Lib[\\/]/i.test(x[1])).at(-1)?.[2].trim() || ''
  // Ruff is a program, no library. A script that tries to import it can only fail again.
  if (/^(?:ImportError|ModuleNotFoundError|AttributeError)\b.*\bruff\b/.test(why)) return '\n\nRuff cannot be imported in a script. Use the tool check_python with the name of the file. It returns the findings and changes nothing.'
  // The text that finds no room is another one each time, and the mistake is the same.
  const room = /Not enough horizontal space/.test(why)
  const key = room ? why : why + '\n' + at
  const times = (errors.get(key) || 0) + 1
  errors.set(key, times)
  // What helps here stands in the line before, so the line that failed may stay as it is.
  if (!room) crashes?.set(key, { times, at, why, script: f.arguments })
  if (times < 2 || !at) return ''
  if (room) return `\n\nThis is the same error as before (${times} times now). Do not place the texts of this PDF by hand any more. Write them to a .md file, a table as | a | b | and a picture as ![](name.png), and turn that file into the PDF with doc_analytics, action "convert_doc". Only if the script itself is wanted, end each full line of it with new_x='LMARGIN', new_y='NEXT' and give narrow columns more width.`
  // The code turned the value down by itself. That line is right, a case before it is missing.
  if (/^raise\b/.test(at)) {
    const values = plainText.split('Values on the line that failed:')[1]?.match(/^\s+\w+ \([^)\n]+\) = .*$/gm)?.slice(0, 3).map((s) => s.trim()).join(', ')
    return `\n\nThis is the same error as before (${times} times now). Every run reads the files as they stand now, nothing old is kept, so the last change did not help. The code refuses this value itself with: ${at.slice(0, 160)}\nNo case before that line takes it${values ? ` (${values})` : ''}. Leave the cases that work as they are, and add one of its own for this value before that line. Do not say that it works until a run shows it.`
  }
  const name = /name '(\w+)' is not defined/.exec(why)?.[1]
  const loop = name && /\bfor\s+(.+?)\s+in\b/.exec(at)?.[1]
  return `\n\nThis is the same error as before (${times} times now), because this line is still the same:\n${at}\n` +
    (loop && !loop.split(/\W+/).includes(name) ? `The loop in it names its values ${loop}, but the line also uses ${name}. ` : '') +
    (loop || /^(?:Syntax|Indentation|ModuleNotFound|Import)/.test(why) ? 'Change exactly this line, or do this part in a simpler way. A change anywhere else cannot help.' : 'What this line gets does not fit it. Compare it with the values shown above, then change this line or the line that makes those values, or do this part in a simpler way.')
}
// Whoever wants a proof for each claim needs the numbers. An edit such as "delete the line with the price" does not.
const LINES = /\bline (?:numbers?|references?)\b|\b(?:log|evidence) lines?\b|\blines? #?\d+|\b(?:which|what) lines?\b|\bcit(?:e[sd]?|ing|ations?)\b|\b(?:prove[sn]?|proof|evidence|point(?:s|ing)? to|refer\w* to)\b[^.!?\n]{0,60}\blines?\b|\blines?\b[^.!?\n]{0,40}\b(?:prove[sn]?|proof|evidence)\b|\w\.(?:log|[ct]sv|jsonl?|txt|xml|md|py|js|html?):\d/i
function forModel(messages, folder, turn) {
  messages = require('./step-notes.cjs').annotate(messages, turn, folder)
  const asked = messages.findLast((m) => m.role === 'user' && !/^\s*</.test(text(m) || ''))
  const keep = LINES.test(require('./places.cjs').typed(text(asked) || ''))
  // Long absolute paths cost tokens and get mistyped. Files in the project are shown by their short name.
  const root = folder ? path.resolve(folder) + path.sep : ''
  const brief = (value) => {
    const m = root && /^(<path>|The file )([^<>\r\n]+?)(<\/path>| has been updated)/.exec(value)
    if (!m || !m[2].toLowerCase().startsWith(root.toLowerCase())) return value
    return m[1] + m[2].slice(root.length) + m[3] + value.slice(m[0].length)
  }
  const again = repeats(messages)
  return messages.map((m) => {
    const value = m.role === 'tool' ? text(m) : undefined
    if (again.has(m)) return { ...m, content: value + again.get(m) }
    if (value === undefined || !/^(?:<path>|The file )/.test(value)) return m
    const shown = flat(brief(keep ? value : plain(value)))
    return shown === value ? m : { ...m, content: typeof m.content === 'string' ? shown : [{ ...m.content[0], text: shown }, ...m.content.slice(1)] }
  })
}

// A picture or a font written into a page as text costs thousands of tokens and tells nothing. An encoded command in a log is what the person asks about.
const flat = (s) => s.replace(/(?<=data:(?:image|audio|video|font|application\/[\w.-]*font[\w-]*)[^\s,]{0,60};base64,)[A-Za-z0-9+/=]{400,}|(?<![A-Za-z0-9+/=])(?:iVBOR|\/9j\/|R0lGOD|UklGR)[A-Za-z0-9+/=]{395,}/g, (m) => /[a-z]/.test(m) && /[A-Z]/.test(m) && /\d/.test(m) ? `[${m.length} characters of data left out]` : m)
const LIMIT = 1600
function clip(value) {
  value = flat(value)
  return value.length <= LIMIT ? value : value.slice(0, LIMIT * 0.6) + '\n[…]\n' + value.slice(-LIMIT * 0.4)
}
// After an edit: the changed places with the lines around them.
function edited(hunks) {
  const parts = hunks.slice(0, 6).map((h) => h.newText.replace(/\n$/, ''))
  if (!parts.length) return ''
  const rest = hunks.length > 6 ? `\n[${hunks.length - 6} more changed places]` : ''
  return '\nThe changed part of the file now reads:\n' + clip(parts.join('\n[…]\n')) + rest
}
// The words that an edit swapped, without the text around them that stayed the same.
function swapped(before, after) {
  const cut = (s) => s.match(/[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) || []
  const [a, b] = [cut(before), cut(after)]
  let from = 0
  let end = 0
  while (from < a.length && a[from] === b[from]) from++
  while (end < a.length - from && end < b.length - from && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  // A bare number says little, so take the word after it along: "30 days".
  let to = a.length - end
  if (to > from && a.slice(from, to).join('').trim().length < 4) to = Math.min(a.length, to + 2)
  return a.slice(from, to).join('').trim()
}
// After an edit: say where the replaced words still stand, so a rename is not left half done.
function stale(after, oldText, newText) {
  const words = swapped(oldText, newText)
  if (words.length < 4 || words.length > 120 || /[\r\n]/.test(words) || !/\p{L}/u.test(words)) return null
  const edge = (c) => /[\p{L}\p{N}_]/u.test(c || '')
  const whole = (row) => {
    for (let i = row.indexOf(words); i >= 0; i = row.indexOf(words, i + 1))
      if (!(edge(words[0]) && edge(row[i - 1])) && !(edge(words.at(-1)) && edge(row[i + words.length]))) return true
    return false
  }
  const rows = after.split(/\r?\n/).filter(whole)
  return rows.length && rows.length <= 40 ? { words, rows, to: swapped(newText, oldText) } : null
}
function remaining(after, oldText, newText) {
  const left = stale(after, oldText, newText)
  if (!left) return ''
  const { words, rows } = left
  return `\nNote: "${words}" still appears on ${rows.length} other line${rows.length > 1 ? 's' : ''} of this file:\n` +
    rows.slice(0, 5).map((r) => r.trim().slice(0, 160)).join('\n') + (rows.length > 5 ? '\n[…]' : '') +
    '\nIf the request means these lines too, such as for a changed name, change them as well. If it is about one entry only, leave them as they are.'
}
// After replacing a whole file: name the lines that disappeared, so a loss is noticed.
// A long code file written anew for a few lines costs minutes, so edit is named for the next change (issue 370).
function replaced(before, after, file = '') {
  if (typeof before !== 'string') return ''
  const kept = new Map(), old = before.split(/\r?\n/), now = after.split(/\r?\n/)
  for (const row of now) kept.set(row, (kept.get(row) || 0) + 1)
  const gone = []
  let same = 0
  for (const row of old) {
    const n = kept.get(row) || 0
    if (n) kept.set(row, n - 1), same++
    else if (row.trim()) gone.push(row)
  }
  const most = Math.max(old.length, now.length)
  const hint = old.length >= 40 && same < most && same >= most * 0.7 && require('./file-access.cjs').CODE.test(file)
    ? `\nThe file is saved. Most of its lines are the same as before. For the next small change to ${path.basename(file)} do not write the whole file again. Use edit: old_string holds only the lines to change, exactly as they stand in the file now, and new_string holds the new ones.` : ''
  if (!gone.length) return hint
  return `\n${gone.length} earlier line${gone.length > 1 ? 's are' : ' is'} no longer in the file:\n` +
    clip(gone.slice(0, 12).join('\n')) + (gone.length > 12 ? `\n[${gone.length - 12} more]` : '') + hint
}

function pairs(s) {
  const out = new Map()
  for (let i = 0; i < s.length - 1; i++) out.set(s.slice(i, i + 2), (out.get(s.slice(i, i + 2)) || 0) + 1)
  return out
}
function likeness(a, size, line) {
  if (line.length < 2 || !size) return 0
  let same = 0
  for (const [k, n] of pairs(line)) same += Math.min(n, a.get(k) || 0)
  return (2 * same) / (size + line.length - 1)
}
// The text to replace was not in the file: show the closest real text.
function closest(content, wanted) {
  const rows = content.split(/\r?\n/)
  if (rows.length > 20000) return ''
  const asked = wanted.split(/\r?\n/)
  const key = asked.reduce((best, r, i) => (r.trim().length > asked[best].trim().length ? i : best), 0)
  const target = asked[key].trim().slice(0, 400)
  const grams = pairs(target)
  let at = -1
  let score = 0.45
  for (const [i, row] of rows.entries()) {
    const s = likeness(grams, target.length - 1, row.trim().slice(0, 400))
    if (s > score) [at, score] = [i, s]
  }
  // A short file is shown whole, which saves reading it again.
  const whole = rows.length <= 40 && content.length <= 1500 ? 'The whole file reads:\n' + (content.trimEnd() || '(it is empty)') + '\nCopy old_string exactly from it, including spaces.' : ''
  if (at < 0) return '\nNothing in the file looks similar. ' + (whole || 'Read the file again before editing.')
  const start = Math.max(0, at - key)
  const shown = rows.slice(start, Math.min(rows.length, start + Math.min(asked.length, 30)))
  if (whole) return '\n' + whole
  return '\nThe closest text in the file is:\n' + clip(shown.join('\n')) + '\nCopy old_string exactly from the file, including spaces.'
}
// An edit of a file that is not there. Its text often stands in the program that makes it.
function noFile(file, wanted) {
  if (fs.existsSync(file)) return ''
  const line = String(wanted || '').split('\n').map((s) => s.trim()).filter((s) => s.length > 5).sort((a, b) => b.length - a.length)[0], dir = path.dirname(file), at = []
  try {
    if (line) for (const f of fs.readdirSync(dir, { withFileTypes: true }).filter((x) => x.isFile()).slice(0, 200)) {
      const p = path.join(dir, f.name)
      if (fs.statSync(p).size < 1e6 && fs.readFileSync(p, 'utf8').includes(line)) at.push(f.name)
    }
  } catch {}
  return `cannot edit "${file}": there is no such file, so nothing was changed. ${at.length ? `The text "${line.slice(0, 80)}" stands in ${at.slice(0, 4).join(', ')} in the same folder.` : 'Look with glob which files there are, or with grep where the text stands.'}`
}
function missed(file, wanted) {
  try {
    if (fs.statSync(file).size > 2e6) return ''
    return closest(fs.readFileSync(file, 'utf8'), wanted)
  } catch {
    return ''
  }
}
// Small models repeat the project folder inside a relative path, or drop a part of a long one.
// When the place they name does not exist but the same file does in the project, use that file.
function locate(call, folder) {
  const search = ['grep', 'glob'].includes(call?.function?.name)
  if (!folder || (!search && !['read', 'write', 'edit', 'read_image'].includes(call?.function?.name))) return
  let args
  try {
    args = JSON.parse(call.function.arguments)
  } catch {
    return
  }
  const field = search ? 'path' : 'file_path'
  const asked = args?.[field]
  if (typeof asked !== 'string' || !asked.trim() || /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(asked)) return
  const full = path.resolve(folder, asked)
  const writing = call.function.name === 'write'
  if (fs.existsSync(full) || (writing && fs.existsSync(path.dirname(full)))) return
  const use = (rest) => {
    call.function.arguments = JSON.stringify({ ...args, [field]: rest || '.' })
    return rest
  }
  const names = asked.split(/[\\/]+/).filter(Boolean)
  const root = path.resolve(folder).split(/[\\/]+/).filter(Boolean)
  const same = (a, b) => a.toLowerCase() === b.toLowerCase()
  // A search may name the project folder itself.
  for (let i = names.length - (search ? 1 : 2); i >= 0; i--) {
    if (!same(names[i], root.at(-1))) continue
    // One matching folder name could be a coincidence. Two in a row is the project folder.
    if (i > 0 && !same(names[i - 1], root.at(-2) || '')) continue
    if (i === 0 && path.isAbsolute(asked)) continue
    const rest = names.slice(i + 1).join(path.sep)
    const target = path.join(folder, rest)
    if (fs.existsSync(writing ? path.dirname(target) : target)) return use(rest)
  }
  // A long path that starts like the project folder, but leaves out a folder on the way.
  if (writing || !path.isAbsolute(asked)) return
  let shared = 0
  while (shared < names.length - 1 && same(names[shared], root[shared] || '')) shared++
  if (shared < 2) return
  for (let i = shared; i < names.length; i++) {
    const rest = names.slice(i).join(path.sep)
    if (fs.existsSync(path.join(folder, rest))) return use(rest)
  }
}
// The mark at the start of a UTF-8 file. Excel and Windows PowerShell need it for umlauts, and the text editor drops it.
const MARK = '\ufeff'
function marked(file) {
  try {
    const b = Buffer.alloc(3), f = fs.openSync(file, 'r')
    try { return fs.readSync(f, b) === 3 && b.toString('utf8') === MARK } finally { fs.closeSync(f) }
  } catch { return false }
}
// Puts it back after an edit. The new version goes along, or the next edit would think that somebody else changed the file.
async function remark(files, target, outcome, ...more) {
  try {
    const text = fs.readFileSync(files.processPath(target), 'utf8'), { version } = await files.writeText(target, MARK + text, { kind: 'replaceIfVersion', version: outcome.version }, ...more)
    return { ...outcome, version }
  } catch { return outcome }
}
module.exports = { LINES, MARK, IDLE, marked, remark, repeats, stuck, why, once, standing, fine, waits, waiting, settled, code, alike, stale, swapped, forModel, plain, edited, remaining, replaced, closest, missed, noFile, locate, numbered }
