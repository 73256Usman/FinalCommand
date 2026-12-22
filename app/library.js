'use strict'
const workToolNames = {
  save_reference: 'Save a public source',
  find_reference: 'Search saved sources',
  list_references: 'List saved sources',
  reference_changes: 'Check a page for changes',
  remove_reference: 'Remove a saved page',
  calculate_exact: 'Calculation',
  solve_equation: 'Verified real solutions',
  convert_units: 'Unit conversion',
  cashflows: 'Periodic cash flows',
  sample_stats: 'Sample statistics',
  simulate_normal: 'Simulation',
  check_ledger: 'Journal check',
  check_balance: 'Balance sheet check',
  check_invoices: 'Invoice review',
  check_workbook: 'Workbook checks',
  analyze_model: 'Scenario result',
  case_record: 'Save a finding',
  case_review: 'Review findings',
  case_remove: 'Remove a finding',
  log_profile: 'Profile JSON Lines',
  data_profile: 'DuckDB · Table profile',
  capture_summary: 'Packet capture summary',
  file_identity: 'Windows file identity',
  test_coverage: 'Coverage.py · Test results',
  inventory_summary: 'jq · Software inventory',
  reference_search: 'SQLite · Search a reference',
  compare_sources: 'Compare project records and public sources',
  ocr_page: 'Tesseract · Read a scan',
  convert_document: 'MarkItDown · Extract Markdown',
  bandit_review: 'Bandit · Review Python',
  dependency_review: 'OSV · Check dependencies',
  code_symbols: 'Serena · Find Python symbols',
  github_activity: 'GitHub · Issues, pull requests and CI',
  library_docs: 'Context7 · Library documentation',
  browser_check: 'Playwright · Test a page',
  devtools_check: 'DevTools · Inspect the console',
  read_document: 'Read PDF or Word',
  inspect_table: 'Inspect spreadsheet',
  review_skill: 'Review skill source',
  check_python: 'Check Python',
  transcribe_audio: 'Transcribe recording',
  project_lookup: 'Search by meaning',
  github_account: 'GitHub account',
  github_repository: 'Read a repository',
  integration_status: 'Connection status',
  control_app: 'App preferences',
  read: 'Read files',
  read_image: 'Inspect an image',
  glob: 'Find files',
  grep: 'Search file contents',
  write: 'Write files',
  edit: 'Edit files',
  apply_patch: 'Apply a patch',
  download_app: 'Download an installer',
  pwsh: 'PowerShell',
  job_list: 'List jobs',
  job_output: 'Read job output',
  job_kill: 'Stop a job',
  mcp__lab__sha256: 'SHA-256 checksum',
  mcp__lab__utc: 'Convert to UTC',
  mcp__lab__text_stats: 'Text statistics',
  mcp__lab__frequencies: 'Count repeated lines',
  mcp__lab__redact: 'Redact sensitive text',
  mcp__lab__log_counts: 'Review log signals',
  mcp__lab__json_check: 'Check JSON',
  mcp__lab__jsonl_check: 'Check JSON Lines',
  search_sources: 'Search the web and papers',
  browse_page: 'Browse public pages and follow links',
  open_browser: 'Open your browser',
  compose_email: 'Draft an email',
  web_fetch: 'Read a web page',
  list_mcp_resources: 'List resources',
  list_mcp_resource_templates: 'List resource templates',
  read_mcp_resource: 'Read a resource',
  ask_user_question: 'Ask for clarification',
  todo_write: 'Plan tasks',
  create_goal: 'Create a goal',
  get_goal: 'Review a goal',
  update_goal: 'Update a goal',
  present: 'Present files',
  schedule_list: 'View schedules',
  schedule_view: 'Schedule details',
  schedule_create: 'Create a schedule',
  schedule_edit: 'Edit a schedule',
  workflow: 'Run a workflow',
  list_agents: 'List agents',
  list_subagent_models: 'List agent models',
  subagent: 'Delegate a task',
  subagent_fork: 'Start a related task',
  send_message: 'Message an agent',
  wait_agent: 'Wait for an agent',
  skill: 'Use a skill',
  plugin_manager: 'Manage plugins',
  cordis_inspect: 'Inspect the runtime',
  cua_run_code: 'Computer use',
}
const builtInLibrary = [
  [
    'Saved sources',
    'save_reference find_reference list_references reference_changes remove_reference',
    'Try “Archive https://example.org”, “Search saved sources for "example"” or “Check changes to https://example.org”.',
  ],
  [
    'Math and units',
    'calculate_exact solve_equation convert_units sample_stats',
    'Try “Calculate (2.4 - 0.3) / 7”, “Solve x^2 - 5*x + 6 = 0” or “Convert 72 km/h to m/s”.',
  ],
  [
    'Accounting and finance',
    'check_balance check_ledger check_invoices check_workbook cashflows',
    'Try “Check ledger.csv”, “Check workbook budget.xlsx” or “NPV at 5% for -100, 60, 70”.',
  ],
  [
    'Simulation and planning',
    'analyze_model simulate_normal',
    'Try “Simulate normal mean 100 sd 12 samples 10000” or “Run scenario plan.json”.',
  ],
  [
    'Project findings',
    'case_record case_review case_remove',
    'Try “Show findings” or “Save finding build as open "Confirm the test version"”. Records stay with the project.',
  ],
  [
    'Logs and data',
    'log_profile data_profile capture_summary',
    'Try “Profile events.jsonl”, “Inspect sample.pcap” or “Profile costs.csv with DuckDB”.',
  ],
  [
    'Software evidence',
    'file_identity test_coverage inventory_summary',
    'Try “Check app.exe metadata”, “Review coverage.json” or “Summarize sbom.json”.',
  ],
  [
    'Offline references',
    'reference_search',
    'Try “Find "error budget" in notes.md”. Include the quotation marks.',
  ],
  [
    'Document extraction',
    'ocr_page convert_document',
    'Try “OCR scan.pdf page 2” or “Read slides.pptx as Markdown”.',
  ],
  [
    'Code and dependencies',
    'code_symbols bandit_review dependency_review',
    'Try “Show symbols in main.py”, “Run Bandit on main.py” or “Check dependencies in requirements.txt”.',
  ],
  [
    'Browser testing',
    'browser_check devtools_check',
    'Try “Use Playwright on page.html” or “Check page.html with DevTools”. Each preview uses a fresh profile.',
  ],
  [
    'Developer references',
    'github_activity library_docs compare_sources',
    'Try “Show CI runs for GitHub owner/repo” or “Context7 React useState”. To cross-check a local CSV, name the file and include up to two public links.',
  ],
  [
    'Documents and project research',
    'read_document inspect_table review_skill check_python transcribe_audio project_lookup',
    'Read files, check Python and plugins, transcribe audio and find sources.',
  ],
  [
    'Accounts and app controls',
    'github_account github_repository integration_status control_app',
    'Check connections, review repositories and change preferences.',
  ],
  [
    'Files and code',
    'read read_image glob grep write edit apply_patch',
    'Find, compare and edit project files. Review changes before saving.',
  ],
  [
    'Commands and jobs',
    'download_app pwsh job_list job_output job_kill',
    'Run commands and monitor jobs. Installer downloads require Windows Package Manager and approval.',
  ],
  [
    'Local calculations',
    'mcp__lab__sha256 mcp__lab__utc mcp__lab__text_stats mcp__lab__frequencies',
    'Check text fingerprints, times and counts. These tools operate on supplied text.',
  ],
  [
    'Log and data review',
    'mcp__lab__redact mcp__lab__log_counts mcp__lab__json_check mcp__lab__jsonl_check',
    'Check JSON records and count log patterns. Review any redaction manually.',
  ],
  [
    'Web, email and research',
    'search_sources browse_page open_browser compose_email web_fetch list_mcp_resources list_mcp_resource_templates read_mcp_resource',
    'Find papers and websites, read sources and draft email.',
  ],
  [
    'Planning and review',
    'ask_user_question todo_write create_goal get_goal update_goal present',
    'Ask questions, track goals, share a result and manage a task list.',
  ],
  [
    'Automation',
    'schedule_list schedule_view schedule_create schedule_edit workflow',
    'Manage repeat tasks while the app and required services are running.',
  ],
  [
    'Agents',
    'list_agents list_subagent_models subagent subagent_fork send_message wait_agent',
    'Coordinate related tasks. Additional agents share local computing resources.',
  ],
  [
    'Integrations',
    'skill plugin_manager cordis_inspect cua_run_code',
    'Manage plugins and use supported desktop applications with permission.',
  ],
]
window.bundledToolCount = new Set(builtInLibrary.flatMap((g) => g[1].split(' '))).size
async function showLibrary() {
  let groups = builtInLibrary.slice(),
    live = await api.registry()
  const baseline = groups.flatMap((g) => g[1].split(' '))
  const extra = live.filter((v) => !baseline.includes(v))
  if (extra.length)
    groups.push(['Other integrations', extra.join(' '), 'Available through installed extensions.'])
  modal(
    'Work tools',
    '<div id="library"><div class="libintro"><small id="libStatus"></small><button id="quickLab">Text utilities</button></div><input id="filterTools" aria-label="Search tools" placeholder="Search by capability or tool name"><small id="toolCount"></small><dl id="libraryRows"></dl><small>Chat does not use tools. Some Work tools require a separate account, connection or installed program.</small></div>',
    [btn('Back', null, toolbox), btn('Done', 'Check', hide, 'primary')],
  )
  $('quickLab').onclick = () => localLab()
  const field = $('filterTools')
  window.updateToolList = (next) => {
    if (!field.isConnected || JSON.stringify(live) === JSON.stringify(next)) return
    live = next
    groups = builtInLibrary.slice()
    const more = live.filter((x) => !baseline.includes(x))
    if (more.length)
      groups.push(['Other integrations', more.join(' '), 'Available through installed extensions.'])
    draw()
  }
  function draw() {
    const q = field.value.trim().toLowerCase(),
      list = $('libraryRows')
    let count = 0
    $('libStatus').textContent = live.length
      ? live.length + ' tools registered for this session'
      : window.bundledToolCount + ' tools in the catalog · Waiting for a session'
    list.replaceChildren()
    for (const [group, keys, hint] of groups) {
      const match = (group + ' ' + hint).toLowerCase().includes(q)
      const names = keys
        .split(' ')
        .filter(
          (x) =>
            (!live.length || live.includes(x)) &&
            (match || x.toLowerCase().includes(q) || workToolNames[x]?.toLowerCase().includes(q)),
        )
      if (!names.length) continue
      count += names.length
      list.append(
        el('dt', '', esc(group)),
        el(
          'dd',
          '',
          esc(hint) +
            '<br>' +
            names
              .map(
                (n) =>
                  '<button class="libTool" data-name="' +
                  esc(n) +
                  '" title="Copy ' +
                  esc(n) +
                  '">' +
                  esc(Object.hasOwn(workToolNames, n) ? workToolNames[n] : n) +
                  '</button>',
              )
              .join(' '),
        ),
      )
    }
    $('toolCount').textContent = q
      ? count + ' matching tool' + (count === 1 ? '' : 's')
      : 'Select a tool to copy its exact name. Access depends on your Work permissions.'
  }
  $('libraryRows').onclick = (e) => {
    const b = e.target.closest('.libTool')
    if (b) copy(b.dataset.name)
  }
  field.oninput = draw
  draw()
  field.focus()
}
