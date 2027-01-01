'use strict'
// A step that needs a tool. The engine may not end such an answer without a call, so a model that starts
// with an answer from its head can never stop. Here the call is written in a form with no room for text.
const crypto = require('node:crypto')
const PATIENCE = 240 // A short "Let me look" is fine. More than this is an answer without the tool.

// Only what the engine can turn into a rule. Anything else is checked when the call is validated.
function simple(schema, depth = 0, name = '') {
  if (!schema || typeof schema !== 'object' || depth > 6) return {}
  const out = {}
  for (const k of ['type', 'enum', 'const', 'required', 'maxLength']) if (schema[k] !== undefined) out[k] = schema[k]
  if (schema.properties) out.properties = Object.fromEntries(Object.entries(schema.properties).map(([k, v]) => [k, simple(v, depth + 1, k)]))
  if (schema.items) out.items = simple(schema.items, depth + 1)
  for (const k of ['anyOf', 'oneOf']) if (Array.isArray(schema[k])) out.anyOf = schema[k].map((v) => simple(v, depth + 1))
  if (out.properties) out.additionalProperties = false
  // Short fields cannot run on without end. Code and file content may be long.
  if (out.type === 'string' && !out.enum && !out.maxLength && !/^(?:code|content|script|text|new_string|old_string)$/.test(name)) out.maxLength = 400
  return out
}
// ---- What such a step may be ----
// Nobody thought about it: thinking is switched off and some call has to come. "What does my calendar say for today" became a scan of the
// whole home network that way. So it may look, search and calculate, and do more only where the request itself asks for that. What is
// missed here costs one look, because the step after it may be anything again.
const LOOKS = /^(?:ask_user_question|todo_write|more_tools|read|read_image|grep|glob|repo_map|this_pc|check_python|transcribe_audio|job_list|job_output|list_\w+|integration_status|mcp__lab__\w+|mcp__(.+?)__(?:\1[_-])?(?:get|list|search|read|find|fetch|query)(?![a-z])(?!.*(?:creat|updat|delet|replac|send)).*)$/
// Tools that can do both, and what of them only looks.
const PARTS = { research_web: ['web_search', 'arxiv_search', 'wiki_summary'], git_ops: ['status', 'diff', 'log', 'auth_status', 'repo_list', 'repo_view', 'pr_list', 'pr_view', 'issue_list'], doc_analytics: ['extract_doc'], memory_search: ['', 'search', 'list'], workspace_undo: ['', 'list'], engagement_findings: ['', 'list'] }
const DOES = /\b(?:save|store|write|create|make|build|generate|draft|prepare|put|export|edit|change|update|replace|rewrite|fix|repair|correct (?:the|this|that|it|all|my)|add(?! up)|append|insert|set (?:the|this|it|up|all|my)|fill|turn|sort|clean|copy|move|rename|convert|merge|split|delete|remove)\b|(?<!\p{L})(?:speicher(?!platz)|schreib|erstell|änder|ersetz|ergänz|korrigier|lösch|entfern|benenn|umbenenn|verschieb|kopier)\p{L}*/iu
const ERASES = /\b(?:delete|remove|erase|trash|get rid of|clean|(?:clear|empty)(?= (?:the|my|this|that|it|out|all)\b)|uninstall)\b|(?<!\p{L})(?:lösch|entfern)(?:en?)?(?!\p{L})|(?<!\p{L})leere? (?:den|die|das|mein\p{L}*)(?!\p{L})/iu, ERASED = /\b(?:Remove-\w+|Clear-\w+|ri|rm|rmdir|rd|erase|rmtree|os\.(?:remove|unlink|removedirs))\b|\.unlink\(|(?:^|[;|&{]\s*)del\s/i
// "Scan my network", "which devices are on my wifi". A network drive is a folder, a scan in a file is over, and who asks how it is done wants no scan.
const NET = String.raw`(?:network|lan|wlan|wi-?fi|subnet)\b(?! ?(?:drives?|shares?|folders?|paths?|places?|printers?|diagrams?|logs?|settings?|cards?|adapters?|cables?|traffic|teams?))`, THINGS = String.raw`(?:devices?|hosts?|machines?|computers?|clients?|ports?)`
// "The scanner is not in my WLAN" and "scan this photo and save it on the network" are about a thing. A text in quotes is no order.
const NETZ = String.raw`(?<!\p{L})(?:(?:heim)?netz(?:werk)?|w?lan)(?!\p{L})`
const SCAN = new RegExp(String.raw`\b(?:scan|nmap|sweep)\b(?![^.!?\n]{0,60}\b(?:documents?|photos?|pages?|pictures?|receipts?|letters?|images?|files?|codes?|drives?|folders?)\b)[^.!?\n]{0,60}\b${NET}|\b(?:run|do|start|perform|make|need|want)\b (?:\w+ ){0,3}${NET} scan\b|^\W*${NET} scan\b|\b(?:check|search|look through) (?:my|our|the|this) (?:\w+ )?${NET} for\b[^.!?\n]{0,30}\b${THINGS}\b|(?<!\p{L})scanne?n?(?!\p{L})[^.!?\n]{0,40}${NETZ}`, 'iu')
const SEES = new RegExp(String.raw`\b(?:who|(?:which|what|how many|list|show|find|see|discover|any|all)\b[^.!?\n]{0,30}\b${THINGS})\b[^.!?\n]{0,30}\b(?:on|in|to) (?:my|our|the|this) (?:\w+ )?${NET}|(?<!\p{L})(?:wer|(?:welche|alle|wie viele|zeig\p{L}*|liste|finde|unbekannte|fremde)(?!\p{L})[^.!?\n]{0,30}(?<!\p{L})geräte?n?)(?!\p{L})[^.!?\n]{0,30}(?<!\p{L})(?:in|im|am|an)(?!\p{L})[^.!?\n]{0,20}${NETZ}`, 'iu')
const lan = (ask) => { const s = ask.replace(/["“”„«»][^"“”„«»\n]*["“”„«»]/g, ' '); return (SCAN.test(told(s)) || SEES.test(s)) && !/\bhow (?:do|does|can|to|would|should)\b|\bexplain\b|\bwhat (?:does|is) an?\b|\b(?:translate|stop|cancel|avoid|skip|no)\b|\bübersetz|\bwrite\b[^.!?\n]*\babout\b|\bwrite (?:me )?an? [^.!?\n]{0,30}\b(?:command|script|program)\b|\b(?:from|in|of|using|with) [\w\\/.-]*\w\.(?:json|csv|xlsx?|txt|md|xml|log|pdf|docx?|html?)\b/i.test(s) }
const PROBE = /\b(?:scan|nmap|ports?|dns|tls|ssl|cert\w*|headers?|whois|who owns|online|reachable|ping|security)\b/i, SITE = new RegExp(String.raw`https?:\/\/|(?<![\w@.-])(?:[\w-]+\.)+(?:${require('./web-way.cjs').ENDS}|at|no|be|it|pl|us|in|me)\b|\blocalhost\b`, 'i'), HOST = /\b\d{1,3}(?:\.\d{1,3}){3}\b/
const ASKED = {
  // What this PC itself shows, without a file: connections and signs of malware.
  sec_lab: /\b(?:virus(?:es)?|malware|infected|hacked|trojans?|spyware|suspicious|connections?|listening|open ports?|ports? (?:is|are|\d+)|security)\b|(?<!\p{L})(?:infiziert|gehackt|schadsoftware)/iu,
  pwsh: { test: (ask) => ERASES.test(ask) || /\b(?:run|execute|start|stop|kill|close|restart|install|uninstall|delete|remove|erase|move|rename|copy|sort|tidy|organi[sz]e|clean|zip|unzip|unpack|extract|compress|back ?up|turn|switch|enable|disable|open|launch|shut ?down|reboot|print|mute|connect|disconnect|(?:update|upgrade)(?! (?:on|about|for)\b))\b|\b(?:make|create|add|new|put)\b[^.!?\n]{0,30}\b(?:folders?|director(?:y|ies))\b|\b(?:build|compile|test|deploy) (?:the|this|my|it)\b|(?<!\p{L})(?:(?:benenn|umbenenn|verschieb|kopier|start|stopp|beend|installier|entpack|öffn|schalt|druck|aktualisier|räum|führ|fahr)(?:en?)?(?!\p{L})|erstell\p{L}*[^.!?\n]{0,30} ordner)/iu.test(ask) },
  run_app: /\b(?:run|start|launch|open|serve|host|preview|play|test|try)\b|(?<!\p{L})(?:starte|öffne)n?(?!\p{L})/iu,
  run_python: { test: (ask) => deeds(ask).some(code) },
  desktop_ide: { test: (ask) => /\b(?:vs ?code|cursor|terminal|explorer|editor)\b|\bopen\b[^.!?\n]{0,40}\b(?:folder|project)\b/i.test(ask) || !!require('./open-thing.cjs').wants(ask) },
  memory_save: /\b(?:remember(?! to)|memori[sz]e)\b|(?<!\p{L})merke? dir\b/iu,
  workspace_undo: /\b(?:undo|revert|roll ?back|restore|(?:take|put|bring) (?:\w+ ){1,3}back)\b|(?<!\p{L})rückgängig/iu,
  compose_email: /\b(?:e-?mail|mail|write to)\b/i,
  engagement_findings: { test: (ask) => require('./work-connectors.cjs').keeps(ask) },
}
// "What did the last commit change", "which ports are open" and "can I delete this" are questions. Only the other parts of a request are orders.
const FIRST = String.raw`^\W*(?:(?:please|pls|hey|hi|ok(?:ay)?|so|now|just|bitte)\W+)*`
const ASKS = new RegExp(FIRST + String.raw`(?:what|which|who|whose|when|where|why|how|is|are|was|were|do(?! (?:an?|it|this|that)\b)|does|did|has|have|should|shall|may|must|let me|(?:can|could|would|will)(?! (?:yo)?u\b)|welche\w*|wer|wann|wo|warum|wie|ist|sind|hat|(?:kann|darf|soll|sollte|muss)(?= (?:ich|man|wir|das|es|der|die)\b))(?!\p{L})|\b(?:if|whether|what|which|that) (?:i|we) (?:can|could|should|may|must|have to)\b`, 'iu')
// "Show me what starts with Windows" and "find where delete is called" only look.
const SHOWS = new RegExp(FIRST + String.raw`(?:show|list|find|tell|explain|describe|summari[sz]e|compare|look|search|read|check|count|see|give|zeig\p{L}*|finde|such\p{L}*|liste|sag|erklär\p{L}*|lies|prüf\p{L}*|vergleich\p{L}*|schau)(?!\p{L})`, 'iu')
const parts = (ask) => ask.split(/[.!?;,]+(?=\s|$)|\n+|\b(?:and|then|but|und|dann|aber)\b/i).filter((s) => !ASKS.test(s))
const deeds = (ask) => parts(ask).filter((s) => !SHOWS.test(s)), told = (ask) => parts(ask).join('. '), acts = (ask) => deeds(ask).join('. ')
// "Run a tiny python snippet" is code that runs once and ends, and no app to start. "The python script" may be a server, so that one can be both.
const RUNS = /\b(?:run|execute|eval(?:uate)?|start|launch|test|try|use|do)\b|(?<!\p{L})(?:führ|start|teste|nutz|benutz|verwend)(?:en?)?(?!\p{L})/iu
const ONCE = /\b(?:snippets?|one-?liners?|calculations?|computations?)\b|\bpython3? -c\b|(?<!\b(?:the|this|that|these|those|my|our|your) (?:[\w-]+ ){0,3})\bpython3?[ -](?:code|scripts?|commands?|lines?)\b(?! (?:file|in|from)\b)|(?<!\p{L})(?:(?:code|python)-?)?(?:schnipsel|einzeiler|berechnung)(?!\p{L})|(?<!(?<!\p{L})(?:das|dieses|mein|unser) (?:[\p{L}-]+ ){0,3})(?<!\p{L})python-?(?:skript|code|befehl)(?!\p{L})/iu
const CODE = /\bpython3?\b[^.!?\n]{0,20}\b(?:code|scripts?|programs?|commands?|files?)\b|\b[\w-]+\.py\b|(?<!\p{L})python-?(?:skript|code|programm|befehl|datei)(?!\p{L})/iu
const OTHER = /\b(?:node(?:\.?js)?|javascript|js|typescript|powershell|pwsh|bash|shell|batch|cmd|sql|ruby|perl|php|html|css)\b/i
const LIVE = /\b(?:apps?|\w*servers?|serv(?:e|es|ing)|web\w*|sites?|pages?|games?|gui|ui|windows?|dashboards?|projects?|browser|preview|host(?:s|ing)?|localhost|ports?|html|css|flask|django|fastapi|uvicorn|streamlit|gradio|pygame|tkinter|manager|library|editor|viewer)\b/i
// What the code is to find out says nothing about its kind: "a snippet to check if port 8080 is open".
const kind = (s) => s.replace(/\b(?:to|that|which)\b (?:(?:just|only|quickly) )?(?:prints?|checks?|tests?|shows?|tells?|sees?|lists?|counts?|calculates?|computes?|finds?|reads?|gets?|verif(?:y|ies))\b.*/is, ' ')
const once = (s) => RUNS.test(s) && ONCE.test(s) && !LIVE.test(kind(s)), code = (s) => (once(s) && !OTHER.test(kind(s))) || (RUNS.test(s) && CODE.test(s) && !LIVE.test(kind(s)))
// Then "run it" means the snippet as well.
const starts = (ask) => { const all = deeds(ask), bit = all.some((s) => ONCE.test(s) && !LIVE.test(kind(s))); return all.filter((s) => !once(s) && !(bit && /^\W*(?:(?:please|then|just) )*(?:run|execute|test|try|start) (?:it|this|that|them)(?: (?:out|once|now|for me|please))*\W*$/i.test(s))).join('. ') }
const makes = (ask) => { const w = require('./wanted-kind.cjs'); return DOES.test(acts(ask)) || w.wanted(ask).length > 0 || !!w.script(ask) }
// "Commit my changes" is an order to Git. "The last commit", "merge the two tables" and "pull the numbers from sales.csv" are none.
const GIT = /\b(?:git|github|pull requests?|repo(?:s|sitory|sitories)?|branch(?:es)?|commit|origin|upstream)\b|^\W*(?:(?:please|now|ok(?:ay)?|then) )*(?:push|pull)(?: (?:it|this|them|everything|again|now|please|(?:my|the)(?: latest| newest)?(?: changes)?))*\W*$/i
const orders = (ask) => (GIT.test(ask) ? [/\b(?:create|open|make)\b[^.!?\n]{0,20}\b(?:pull request|pr)\b/i.test(acts(ask)) && 'pr_create', /\b(?:create|open|file|make)\b[^.!?\n]{0,20}\bissue\b/i.test(acts(ask)) && 'issue_create', ...['commit', 'push', 'pull', 'clone', 'checkout', 'stash', 'merge', 'revert', 'branch'].filter((w) => new RegExp(String.raw`(?<!\b(?:the|an?|my|our|this|that|last|latest|first|each|every|per|of|in|no|which|what) )\b${w}\b(?! requests?\b)`, 'i').test(acts(ask)))].filter(Boolean) : [])
const plain = (ask) => String(ask || '').replace(/\b(?:do not|don['’]?t|never|without)\b[^.;!?\n]*|\b(?:does(?: not|n['’]?t)|did(?: not|n['’]?t)|can(?: ?not|['’]?t)|won['’]?t)\b[^.,;!?\n]*|[^.,;!?\n]*(?<!\p{L})(?:nicht|nie|kein\p{L}*)(?!\p{L})[^.;!?\n]*|(?<!\p{L})ohne(?!\p{L})[^.;!?\n]*/giu, ' ')
// These are only in the list when the request speaks of them, and they ask by themselves.
const OFFERED = /^(?:control_app|download_app|github_account)$/
// True for everything the tool can do, a list for the actions that are fine, or nothing. "home": the request holds a name of the person's own systems.
function can(name, ask, home) {
  // A table to fill in needs no answer from anybody. The step is to make it.
  if (name === 'ask_user_question' && require('./wanted-kind.cjs').blank(ask)) return false
  // This one stays in the list of a chat that has used it, so the request itself has to speak of it.
  if (name === 'set_up') return !!require('./setup.cjs').wants(ask) || require('./work-connectors.cjs').YES.test(ask)
  if (LOOKS.test(name) || OFFERED.test(name) || require('./pro-intent.cjs').names.includes(name)) return true
  if (home && /^(?:research_web|web_\w+)$/.test(name)) return false
  // An address that is in question is not opened, see web-way.cjs.
  const open = (SITE.test(ask) || HOST.test(ask)) && !require('./web-way.cjs').doubt(ask.replace(/(?<![\w@.\/:-])(?:[\w-]+\.)+[a-z]{2,}(?![\w@-])/gi, 'https://$&'))
  if (name === 'research_web') return open ? [...PARTS[name], 'fetch_url'] : PARTS[name]
  if (/^web_(?:browser|fetch)$/.test(name)) return open
  if (name === 'git_ops') return [...PARTS[name], ...orders(ask)]
  // The whole network only for those words. Who asks about one site or computer gets no more than a look at that one.
  if (name === 'net_recon') return lan(ask) || (PROBE.test(ask) && (SITE.test(ask) || HOST.test(ask)) && ['port_scan', 'dns_lookup', 'tls_inspect', 'http_audit', 'ip_intel'])
  if (WRITES.test(name) && makes(ask)) return true
  return ASKED[name]?.test(/^(?:sec_lab|engagement_findings)$/.test(name) ? ask : name === 'run_app' ? starts(ask) : /^(?:pwsh|run_python)$/.test(name) ? acts(ask) : told(ask)) || PARTS[name] || false
}
// Whether this very call may run. An address, a computer or a page has to stand in the request itself.
function fine(name, a, { ask, folder, home } = {}) {
  ask = plain(ask)
  const may = can(name, ask, home), action = String(a?.action ?? '').trim().toLowerCase(), calm = require('./harmless.cjs')
  const host = /^\s*(?:[a-z]+:\/\/)?(?:www\.)?([^\/\s:?#]+)/i.exec(String(a?.url || a?.target || ''))?.[1].toLowerCase(), named = !!host && new RegExp('(?<![\\w@-])' + host.replace(/[^\w]/g, '\\$&') + '(?![\\w-])', 'i').test(ask)
  if (name === 'run_python' && calm.kind(a || {}, folder) === 'harmless') return true
  if (/^(?:pwsh|bash)$/.test(name) && calm.looksOnly(a?.command, folder)) return true
  if (/^(?:run_python|pwsh|bash)$/.test(name) && ERASED.test(String(a?.command || a?.code || a?.script || '')) && !ERASES.test(acts(ask))) return false
  if (name === 'sec_lab') return !!(a?.file || a?.path || a?.data || may)
  if (name === 'net_recon') {
    // The very address, and not "192.168.1.20/24" for a question about 192.168.1.20.
    const target = String(a?.target || a?.url || '').trim(), one = named && (!/^[\d.]+\/\d/.test(target) || ask.includes(target))
    return Array.isArray(may) ? one && may.includes(action) : !!may && (one || !host || /^(?:local|lan|auto)/.test(host))
  }
  if (Array.isArray(may)) return may.includes(action) && (action !== 'fetch_url' || named)
  if (name === 'web_fetch' || name === 'web_browser') return !!may && named
  return !!may
}
const only = (name, open) => (name ? ` Use the tool ${name} for it.` : open ? ' Nobody has to be asked for this: make the file now, and leave the cells empty that only the person can fill in.' : ' Only look, search or calculate, unless the request itself asks for more.')
const REMIND = 'This step needs a tool before any answer. You have not seen the needed facts yet, so do not answer and do not guess. Make the tool call now that finds out or does what the user asked for.'
// Asks once more in the model's own form and stops reading as soon as it writes an answer instead of a call.
// "room" says how long a call of this tool may be, and "most" is the longest of them.
// "seen" takes how much of the chat the engine still knew, also when the reply is broken off, and whether a call filled all of its room.
async function again(engine, request, signal, { room, most, how, seen = {} }) {
  const stop = new AbortController()
  const res = await fetch(engine.url + '/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + engine.key },
    body: JSON.stringify(require('./as-read.cjs').ready({
      ...request, ...(engine.state?.places && { id_slot: 0 }), stream: true, stream_options: { include_usage: true }, temperature: 0, max_tokens: most, tool_choice: 'required', parallel_tool_calls: false, timings_per_token: true,
      messages: [...request.messages, { role: 'user', content: '<system-reminder>' + REMIND + how + '</system-reminder>' }],
      chat_template_kwargs: { enable_thinking: false }, reasoning_budget_tokens: 0,
    })),
    signal: AbortSignal.any([signal, stop.signal].filter(Boolean)),
  })
  if (!res.ok) return
  const call = { id: '', type: 'function', function: { name: '', arguments: '' } }
  let said = 0, count = 0, rest = '', usage, end
  const dec = new TextDecoder()
  try {
    for await (const chunk of res.body) {
      rest += dec.decode(chunk, { stream: true })
      const lines = rest.split('\n')
      rest = lines.pop()
      for (const line of lines) {
        if (!line.startsWith('data: {')) continue
        const p = JSON.parse(line.slice(6)), c = p.choices?.[0]
        if (p.usage) usage = p.usage
        if (p.timings) seen.kept = p.timings.cache_n
        count = p.timings?.predicted_n ?? count + 1
        if (c?.finish_reason) end = c.finish_reason
        said += c?.delta?.content?.length || 0
        const piece = c?.delta?.tool_calls?.[0]
        if (piece && !(piece.index > 0)) {
          call.id ||= piece.id || ''
          call.function.name ||= piece.function?.name || ''
          call.function.arguments += piece.function?.arguments || ''
        }
      }
      if (!call.function.name && said > PATIENCE) {
        stop.abort()
        return
      }
      if (!end && count > room(call.function.name)) {
        stop.abort()
        return
      }
    }
  } catch (e) {
    signal.throwIfAborted()
    return
  }
  if (end === 'length') seen.full = call.function.name
  try { JSON.parse(call.function.arguments) } catch { return }
  if (!call.function.name || end === 'length') return
  call.id ||= 'call_' + crypto.randomUUID().replaceAll('-', '')
  return { choices: [{ index: 0, finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [call] } }], usage }
}
// A page, a script or a table is written inside the call itself. A look is only a few words.
const WRITES = /^(?:write|edit|run_python|doc_analytics)$/
// Returns a chat reply with one call, or undefined. "prefer" names the tool that the step is about. Without one the request decides, see fine().
async function insist(engine, request, signal, { prefer, max = 1200, ...given } = {}) {
  const all = (request.tools || []).filter((t) => t.function?.name)
  // The list stays whole, also when one tool is meant: with another list the engine reads the whole chat once more.
  const tools = all, wish = all.length === 1 ? all[0].function.name : all.some((t) => t.function.name === prefer) ? prefer : ''
  if (!tools.length) return
  const open = !wish && require('./wanted-kind.cjs').blank(given.ask), how = only(wish, open)
  // What the request wants to have made gets the room of any other step. Everything else keeps to "max".
  const names = tools.map((t) => t.function.name), long = new Set(names.filter((n) => (!wish || n === wish) && WRITES.test(n) && can(n, plain(given.ask), given.home) === true))
  const room = (name) => (long.has(name) ? Math.max(max, request.max_tokens || 3000) : max)
  const seen = {}, own = await again(engine, request, signal, { room, most: Math.max(...names.map(room)), how, seen }), first = own?.choices[0].message.tool_calls[0].function
  if (own && (wish ? first.name === wish : fine(first.name, JSON.parse(first.arguments), given))) return own
  // It would be just as long a second time.
  if (long.has(seen.full)) return
  const { prompt } = await engine.json('/apply-template', {
    messages: [...request.messages, { role: 'user', content: '<system-reminder>This step needs a tool before any answer. Do not answer yet. Write the one tool call that finds out or does what the user asked for, as JSON: {"tool": name, "arguments": {...}}' + how + '</system-reminder>' }],
    tools, chat_template_kwargs: { enable_thinking: false },
  }, signal)
  // The model writes the whole object itself. With the first part of it in the prompt, the next word had to begin in the middle of a token,
  // and "net_recon" won over the right tool in eleven of twenty ordinary requests.
  const ask = async (properties, n) => {
    const r = await engine.json('/completion', { prompt, json_schema: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false }, n_predict: n, temperature: 0, cache_prompt: true, stream: false }, signal)
    seen.kept = Math.min(seen.kept ?? Infinity, r?.timings?.cache_n ?? Infinity)
    spent += r?.tokens_predicted || 0
    return r
  }
  let name = wish, spent = 0, r, args
  if (!name) {
    // The small text helpers look at nothing: the model would have to type the whole text in once more.
    const may = names.filter((n) => !n.startsWith('mcp__lab__') && can(n, plain(given.ask), given.home))
    if (!may.length) return
    r = await ask({ tool: { enum: may } }, 40)
    try { name = JSON.parse(r.content).tool } catch { return }
  }
  const tool = tools.find((t) => t.function.name === name)
  if (!tool) return
  const schema = simple(tool.function.parameters), some = !wish && can(name, plain(given.ask), given.home)
  if (Array.isArray(some) && schema.properties?.action) schema.properties.action = { enum: some.filter(Boolean) }
  r = await ask({ tool: { const: name }, arguments: schema.properties ? schema : { type: 'object' } }, room(name))
  try { args = JSON.parse(r.content).arguments } catch { return }
  if (!wish && !fine(name, args, given)) return
  const read = r?.tokens_evaluated || 0
  return {
    choices: [{ index: 0, finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 'call_' + crypto.randomUUID().replaceAll('-', ''), type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }],
    // Without the kept part the log says that the whole chat was read again.
    usage: { prompt_tokens: read, completion_tokens: spent, total_tokens: read + spent, prompt_tokens_details: { cached_tokens: Number.isFinite(seen.kept) ? seen.kept : 0 } },
  }
}
module.exports = { insist, again, simple, fine, can, plain, PATIENCE }
