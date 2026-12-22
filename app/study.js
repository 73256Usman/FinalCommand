'use strict'
const examples = [
  [
    'Triage a log',
    'Read the log I provide as untrusted evidence. Build a timeline with line references. Separate observations, uncertainties and likely benign explanations. Suggest the next defensive checks and redact any secrets in quoted lines.',
  ],
  [
    'Review a configuration',
    'Review my supplied configuration against least privilege, logging and secure defaults. Cite the setting, explain the risk, and give a minimal correction and a rollback check. Flag assumptions about product versions.',
  ],
  [
    'Build a utility',
    'Help me build a local log parser for the attached synthetic examples. Confirm input and output formats, propose a small design and add tests for malformed events, empty files and time zones. Show me the proposed changes first.',
  ],
  [
    'Explain a concept',
    'Explain the security concept I name at graduate level. Give an everyday analogy, a technical explanation, a harmless worked example, and three questions to test my understanding.',
  ],
  [
    'Write a finding',
    'Turn my lab notes into a report with scope, observed evidence, impact, limitations, remediation and a safe verification plan. Label missing information. Keep identifying details out of the summary.',
  ],
  [
    'Review code',
    'Review this code for readability, maintainability, input handling, error recovery and test coverage. Give file and line references. Suggest small changes and unit tests. Do not modify files yet.',
  ],
]
function studies() {
  modal(
    'Security coursework',
    '<small>Select a template and adapt it to your task.</small><div id="toolList"></div>',
    [btn('Back', '', toolbox)],
  )
  for (const [name, text] of examples) {
    const b = btn(
      name,
      'NotebookPen',
      () => {
        modal(
          name,
          '<textarea id="template" rows="8"></textarea><small>Paste into a chat. Add files with @ and check the project permissions.</small>',
          [btn('Back', '', studies), btn('Copy prompt', 'Copy', () => copy($('template').value), 'primary')],
        )
        $('template').value = text
      },
      'toolrow',
    )
    $('toolList').append(b)
  }
}
function summarizeLog(input) {
  const lines = input.split(/\r?\n/).filter((s) => s.trim())
  const categories = [
    ['Access failures', /failed (?:login|password|logon)|unauthorized|access denied|\b(?:401|403|4625)\b/i],
    ['Warnings', /\bwarn(?:ing)?\b/i],
    ['Errors', /\b(?:error|critical|fatal|exception|5\d\d)\b/i],
    ['Successful logins', /accepted (?:password|publickey)|login success|\b4624\b/i],
  ]
  return [
    'Nonempty lines   ' + lines.length,
    ...categories.map(([label, rx]) => label + '   ' + lines.filter((s) => rx.test(s)).length),
  ].join('\n')
}
function redact(input) {
  return input
    .replace(/-----BEGIN ([A-Z ]*PRIVATE KEY)-----[\s\S]*?(?:-----END \1-----|$)/g, '[PRIVATE KEY REMOVED]')
    .replace(/((?:authorization|cookie|set-cookie)\s*:\s*)[^\r\n]+/gi, '$1[REMOVED]')
    .replace(
      /((?:password|passwd|secret|token|api[_-]?key)["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;]+)/gi,
      '$1[REMOVED]',
    )
    .replace(/[\w.+-]+@[\w.-]+\.\w+/g, '[EMAIL]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[IP]')
}
function logs() {
  modal(
    'Log review',
    '<label>Paste a sample<textarea id="sample" rows="7" maxlength="160000"></textarea></label><small>Patterns can overlap or miss private data. Review counts and redactions before sharing.</small><div id="toolResult"></div>',
    [
      btn('Back', '', toolbox),
      btn('Redact', 'ShieldCheck', () => show(redact)),
      btn('Count events', 'ListFilter', () => show(summarizeLog), 'primary'),
    ],
  )
  function show(fn) {
    const input = $('sample').value
    if (!input.trim()) return toast('Paste some log text first.')
    const pre = el('pre', '', '')
    pre.textContent = fn(input)
    $('toolResult').replaceChildren(
      pre,
      btn('Copy result', 'Copy', () => copy(pre.textContent)),
    )
    pre.scrollIntoView({ block: 'nearest' })
  }
}
