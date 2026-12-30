'use strict'
// The model sees the everyday tools, plus the special ones this chat needs. Anything else is
// listed by name in more_tools and can be opened at any time. Fewer descriptions leave more
// room for the work, which matters most on small devices.
const { ENDS } = require('./web-way.cjs')
const GROUPS = {
  documents: {
    tools: ['doc_analytics'],
    about: 'SQL over CSV, Excel and Parquet; read and create PDF, Word, Excel and PowerPoint; convert documents; what differs between two versions of a file; saved plans',
    words: /\b(?:sql|duckdb|parquet|excel|xlsx?|spreadsheets?|workbooks?|pdfs?|docx?|word (?:doc|file|document)|(?<!\dk?(?:ish)?[ -])word (?:(?:cover )?letter|summary|brief|proposal|plan|outline|notes?)|pptx?|powerpoint|slides?|slide deck|presentation|pandoc|convert|invoices?|ledgers?|accounting|trackers?|contracts?|reports?|memos?|r[eé]sum(?:es?)?|cv|compar\w+ (?:the |these |those |both |two |my )*(?:files?|versions?|documents?|drafts?|tables?)|(?:differ\w*|chang\w+) between|(?:two|both|old(?:er)?|new(?:er)?|previous) versions?)\b/i,
    guide: 'Use doc_analytics for SQL over tables, PDF, DOCX, XLSX, PPTX, pandoc conversion, comparing two versions of a file and persistent plans.',
  },
  web: {
    tools: ['research_web', 'web_fetch'],
    about: 'live web search, web pages, papers, Wikipedia, public GitHub',
    words: /\b(?:search|web|website|online|internet|arxiv|papers?|wiki|wikipedia|https?|urls?|links?|fetch|research|articles?|news|latest|current(?:ly)?|today|recent|prices?|weather|versions?|release|look up|github|source|cite|citations?|market|competitors?|law|regulations?|who is|when (?:is|did|was))\b|https?:/i,
    guide:
      'For current prices, dates, versions, recent events, or any fact you are uncertain about, verify it live with research_web (web_search, fetch_url, arxiv_search, wiki_summary, github_api) instead of guessing. If that fails or returns nothing, say so clearly.',
  },
  browser: {
    tools: ['web_browser', 'run_app'],
    about: 'a real browser panel: click, fill in forms, sign in, use sites and local pages, run a web app of this project live',
    // "Go to u.gg" and "on taskpad.app add ..." are about a site as well.
    words: new RegExp(String.raw`\b(?:browser|browse|sign(?:ing)? ?(?:in|up)|log(?:ging)? ?(?:in|on)|click|website|web ?page|web ?site|site|form|fill (?:in|out)|localhost|127\.0\.0\.1|screenshot|portal|dashboard|book|order|checkout|preview|(?:web ?)?apps?|games?|landing page|(?:start|run|test|host|serve) (?:it|this|the (?:app|server|project)))\b|https?:\/\/|(?<![\w@.-])(?:on|onto|to|at|from|into|open|visit|use|browse|check|search|website) (?:[a-z\d-]+\.)+(?:${ENDS})(?![\w@-])|\b(?:open|show|display|preview)\b[^\n]{0,200}\.(?:eml|msg)\b`, 'i'),
    guide: 'Use web_browser when a page has to be clicked, filled in, signed in to or tested. To look something up on a site use its action search with url and text. It answers with the whole page as text and numbers to use as ref. To start a web page, app, game or server of this project use run_app, never pwsh: it stays live in the browser panel and is tried out at once.',
  },
  git: {
    tools: ['git_ops'],
    about: 'Git and GitHub: status, diff, branch, commit, push, pull requests',
    words: /\b(?:git|github|commit(?:s|ted)?|push|pull|clone|branch(?:es)?|diff|merge|repo(?:sitory|s)?|pr|prs|pull requests?|issues?|version control)\b/i,
    guide: 'Use git_ops for Git and GitHub work.',
  },
  security: {
    tools: ['net_recon', 'sec_lab', 'sec_cli', 'engagement_findings'],
    about: 'network checks, packet, binary and log forensics, security command line tools, assessment findings',
    words: /\b(?:scan|ports?|nmap|dns|tls|ssl|certs?|certificates?|headers?|cookies?|pcaps?|packets?|binary|binaries|elf|pe|exe|malware|virus|yara|audit|vuln\w*|cve\S*|secrets?|gitleaks|trivy|jwt|hash(?:es)?|cidr|subnets?|xor|sockets?|connections?|findings?|pentest\w*|mitre|scope|network|lan|wi-?fi|security|forensics?|exploit\w*|ctf|encod\w*|decod\w*|base64|logs?)\b/i,
    guide:
      'Use net_recon(action="local_network") to scan "my network" or the LAN, so the real subnet is detected. Use sec_lab and sec_cli for forensics and portable security tools, and engagement_findings for assessment reports. Never claim a scan type or result that no tool returned.',
  },
  team: {
    tools: ['subagent', 'subagent_fork', 'send_message', 'list_agents', 'wait_agent'],
    about: 'helper agents that work on separate parts of a large job',
    words: /\b(?:sub-?agents?|agents?|delegate|in parallel|helpers?|team)\b/i,
  },
  computer: {
    tools: ['this_pc'],
    about: 'facts about this computer: hardware, free space, memory, battery, running and installed programs, network',
    words: /\b(?:(?:my|this|the) (?:pc|computer|laptop|machine|system|drives?|disks?)|windows version|ram|memory|cpu|processor|gpu|graphics card|battery|disk|drives?|free space|storage|running|installed|programs?|process(?:es)?|services?|uptime|wi-?fi|ip address|specs?|hardware|system info\w*|(?:left|free|space) (?:on|in) [a-z](?=:))\b/i,
    guide: 'Use this_pc for every question about this computer: hardware, free space, what runs, what is installed.',
  },
  desktop: {
    tools: ['desktop_ide'],
    about: 'open programs, files, folders and web pages on this PC, or the project in VS Code, Cursor or a terminal',
    words: /\b(?:vs ?code|cursor|terminal|ide|editor|explorer|open (?:the |my )?(?:project|folder)|(?:open|launch|start)(?: up)? (?:my |the )?(?!it\b|this\b|that\b|an?\b|issues?\b|source\b|ports?\b|questions?\b|by\b|with\b|the\b|over\b|from\b)[\w-]+)\b/i,
    guide: 'Use desktop_ide with action open to start a program or to open a file, a folder or a web page for the person, and its other actions for VS Code or a terminal.',
  },
  checks: {
    tools: [/^mcp__lab__/],
    about: 'small text helpers: JSON and JSONL checks, hashes, counts, redaction, UTC time',
    words: /\b(?:jsonl|sha-?256|checksum|redact\w*|utc|timestamps?|word count|count (?:the )?(?:words|lines|records))\b/i,
  },
}
// Always there on roomy devices. On small ones they open like the groups above.
const COMFORT = {
  notes: { tools: ['memory_save', 'memory_search'], about: 'save and search lasting notes', words: /\b(?:remember|memory|memories|notes?|recall|forget|last time|previously)\b/i, guide: 'Use memory_save and memory_search for persistent notes.' },
  planning: { tools: ['todo_write'], about: 'a visible task list for long jobs', words: /\b(?:plan|steps?|project|build|everything|all of|then)\b/i },
  project: { tools: ['repo_map', 'workspace_undo', 'check_python'], about: 'code map of the project, lint a Python file, undo recent file changes', words: /\b(?:check_python|ruff|lint\w*|static(?:ally)? (?:check|analy\w+|review)|project|codebase|repo|architecture|structure|refactor|rename|undo|revert|restore|roll ?back)\b/i, guide: 'Use repo_map to get oriented in a codebase and workspace_undo to take back file changes.' },
  jobs: { tools: ['job_output', 'job_list', 'job_kill'], about: 'follow or stop commands running in the background', words: /\b(?:server|background|watch|long[- ]running|dev|start|run)\b/i },
}
// Up to this size the short list is shown. The rules and the full list take about 13,900 tokens, and that has to be less than half: at 14,592
// every step was refused as too long, and at 24,576 a long file was cut before the model had seen it.
const SMALL = 28671
const has = (g, name) => g.tools.some((t) => (typeof t === 'string' ? t === name : t.test(name)))
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
function groups(small) {
  return small ? { ...GROUPS, ...COMFORT } : GROUPS
}
// Decided from the whole chat, so the list only grows and the prompt cache stays valid.
function wanted(messages, small) {
  const all = groups(small)
  const open = new Set()
  const asked = messages
    .filter((m) => m.role === 'user' && !/^\s*<(?:system|environment|runtime|skill|time|context|agent|reminder)/i.test(text(m)))
    .map(text).join('\n').slice(-60000)
  // "prices.csv" is a file, not a question about prices.
  const words = asked.replace(/(?<![\w/:.])[\w-]+\.(?!com\b|org\b|net\b|io\b)[a-z]\w{1,5}\b/gi, ' ')
  const used = new Set()
  for (const m of messages)
    for (const c of m.tool_calls || []) {
      const name = c.function?.name
      used.add(name)
      if (name !== 'more_tools') continue
      try {
        const group = JSON.parse(c.function.arguments).group
        if (Object.hasOwn(all, group)) open.add(group)
      } catch {}
    }
  const background = messages.some((m) => m.role === 'tool' && /\bjob[_ -]?(?:id|\d)|background job/i.test(text(m).slice(-600)))
  for (const [name, g] of Object.entries(all))
    if (g.words.test(name === 'web' ? words : asked) || [...used].some((n) => n && has(g, n)) || (name === 'jobs' && background)) open.add(name)
  return open
}
function menu(closed, all) {
  return {
    type: 'function',
    function: {
      name: 'more_tools',
      description: 'Open more tools when the current ones cannot do the job. Groups: ' +
        closed.map((n) => `${n} (${all[n].about})`).join('; ') + '.',
      parameters: {
        type: 'object',
        required: ['group'],
        properties: { group: { type: 'string', enum: closed, description: 'The group to open.' } },
      },
    },
  }
}
// Full access never asks for a wider sandbox, so those fields and rules are only noise there.
function trim(tool, full) {
  const f = tool.function
  if (!full || !['pwsh', 'edit', 'write'].includes(f.name)) return tool
  const { sandbox_permissions, justification, ...properties } = f.parameters?.properties || {}
  const description = f.name !== 'pwsh' ? f.description
    : 'Run a PowerShell command and return its output. Each call starts a fresh process in the project folder; pass `workdir` instead of using cd. Long output keeps its end, and the full text is saved to a file whose path is shown. Before any delete or move, check the exact path first. Names such as $HOME are reserved.'
  return { ...tool, function: { ...f, description, parameters: { ...f.parameters, properties } } }
}
function select(body, ctx, full, late) {
  if (!body.tools?.length) return { guides: [], hidden: [] }
  const small = ctx > 0 && ctx <= SMALL
  const all = groups(small)
  const open = wanted(body.messages, small)
  if (late) open.delete('web')
  const hidden = []
  const closed = new Set()
  const canOpen = body.tools.some((t) => t.function?.name === 'more_tools')
  const shown = []
  for (const t of body.tools) {
    const name = t.function?.name
    if (name === 'more_tools') continue
    const group = Object.keys(all).find((g) => has(all[g], name))
    if (!group || open.has(group)) shown.push(trim(t, full))
    else {
      closed.add(group)
      hidden.push(t)
    }
  }
  if (closed.size && canOpen) shown.push(menu([...closed], all))
  else if (closed.size) shown.push(...hidden.splice(0))
  body.tools = shown
  const names = shown.map((t) => t.function.name)
  const guides = Object.values({ ...GROUPS, ...COMFORT }).filter((g) => g.guide && names.some((n) => has(g, n))).map((g) => g.guide)
  return { guides, hidden }
}
module.exports = { select, wanted, GROUPS, COMFORT, SMALL }
