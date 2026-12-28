'use strict'
// Portable SQLite engagement findings ledger & pentest/research report exporter.
// Stored at <FinalCommand>/data/engagements.db using Node 24's built-in node:sqlite.
const fs = require('node:fs'),
  path = require('node:path')
const { DatabaseSync } = require('node:sqlite')

const root = path.resolve(__dirname, '..')
let dbInst = null
let dbPathCur = ''

const SEVERITIES = ['Critical', 'High', 'Medium', 'Low', 'Info']
const SEV_ORDER = { Critical: 1, High: 2, Medium: 3, Low: 4, Info: 5 }

function dbFile(customPath) {
  return customPath || path.join(process.env.FINALCOMMAND_STATE || path.join(root, 'data'), 'engagements.db')
}

function openDb(customPath) {
  const file = dbFile(customPath)
  if (dbInst && dbPathCur === file) return dbInst
  if (dbInst) {
    try { dbInst.close() } catch {}
    dbInst = null
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS findings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      engagement TEXT NOT NULL DEFAULT 'default',
      title TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'Medium',
      cvss TEXT NOT NULL DEFAULT '',
      mitre_id TEXT NOT NULL DEFAULT '',
      target TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Open',
      description TEXT NOT NULL DEFAULT '',
      reproduction TEXT NOT NULL DEFAULT '',
      evidence TEXT NOT NULL DEFAULT '',
      remediation TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `)
  dbInst = db
  dbPathCur = file
  return db
}

function normSeverity(s) {
  const said = String(s ?? '').trim().toLowerCase()
  if (!said) return 'Medium'
  // Two ratings in one text are none, or the list would silently show only the first.
  const [match, more] = SEVERITIES.filter((x) => new RegExp(`\\b(?:${x.slice(0, 4)}|${x.slice(0, 3)}\\b${x === 'Medium' ? '|moderate' : ''})`, 'i').test(said))
  if (!match || more) throw new Error(`severity must be one of ${SEVERITIES.join(', ')}, not "${said.slice(0, 40)}". Nothing was changed.`)
  return match
}

function addFinding(input = {}, customPath) {
  const title = String(input.title || '').trim()
  if (!title) throw new Error('Finding title is required.')
  const db = openDb(customPath)
  const now = new Date().toISOString()
  const engagement = String(input.engagement || 'default').trim().slice(0, 120) || 'default'
  const severity = normSeverity(input.severity)
  const status = String(input.status || 'Open').trim().slice(0, 32)
  const info = db
    .prepare(
      `INSERT INTO findings(engagement, title, severity, cvss, mitre_id, target, status, description, reproduction, evidence, remediation, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      engagement,
      title.slice(0, 240),
      severity,
      String(input.cvss || '').trim().slice(0, 64),
      String(input.mitre_id || input.mitre || '').trim().slice(0, 64),
      String(input.target || '').trim().slice(0, 240),
      status,
      String(input.description || '').trim().slice(0, 8000),
      String(input.reproduction || '').trim().slice(0, 8000),
      String(input.evidence || '').trim().slice(0, 4000),
      String(input.remediation || '').trim().slice(0, 4000),
      now,
      now,
    )
  return { id: Number(info.lastInsertRowid), engagement, title, severity, status }
}

function listFindings({ engagement = '', severity = '', status = '', limit = 50 } = {}, customPath) {
  const db = openDb(customPath)
  const where = []
  const params = []
  if (engagement) { where.push('lower(engagement) = lower(?)'); params.push(String(engagement)) }
  if (severity) { where.push('lower(severity) = lower(?)'); params.push(normSeverity(severity)) }
  if (status) { where.push('lower(status) = lower(?)'); params.push(String(status)) }
  const sql =
    'SELECT * FROM findings' +
    (where.length ? ' WHERE ' + where.join(' AND ') : '') +
    ' ORDER BY id DESC LIMIT ?'
  params.push(Math.max(1, Math.min(200, Number(limit) || 50)))
  const rows = db.prepare(sql).all(...params)
  rows.sort((a, b) => (SEV_ORDER[a.severity] || 9) - (SEV_ORDER[b.severity] || 9) || b.id - a.id)
  return rows
}

function updateFinding(id, patch = {}, customPath) {
  const db = openDb(customPath)
  const existing = db.prepare('SELECT * FROM findings WHERE id = ?').get(Number(id))
  if (!existing) throw new Error(`Finding #${id} not found.`)
  const next = {
    title: patch.title !== undefined ? String(patch.title).trim().slice(0, 240) : existing.title,
    severity: patch.severity ? normSeverity(patch.severity) : existing.severity,
    cvss: patch.cvss !== undefined ? String(patch.cvss).trim().slice(0, 64) : existing.cvss,
    mitre_id: patch.mitre_id !== undefined ? String(patch.mitre_id).trim().slice(0, 64) : existing.mitre_id,
    target: patch.target !== undefined ? String(patch.target).trim().slice(0, 240) : existing.target,
    status: patch.status !== undefined ? String(patch.status).trim().slice(0, 32) : existing.status,
    description: patch.description !== undefined ? String(patch.description).trim().slice(0, 8000) : existing.description,
    reproduction: patch.reproduction !== undefined ? String(patch.reproduction).trim().slice(0, 8000) : existing.reproduction,
    evidence: patch.evidence !== undefined ? String(patch.evidence).trim().slice(0, 4000) : existing.evidence,
    remediation: patch.remediation !== undefined ? String(patch.remediation).trim().slice(0, 4000) : existing.remediation,
  }
  db.prepare(
    `UPDATE findings SET title=?, severity=?, cvss=?, mitre_id=?, target=?, status=?, description=?, reproduction=?, evidence=?, remediation=?, updated_at=? WHERE id=?`,
  ).run(
    next.title, next.severity, next.cvss, next.mitre_id, next.target, next.status,
    next.description, next.reproduction, next.evidence, next.remediation,
    new Date().toISOString(), Number(id),
  )
  return { id: Number(id), updated: true, severity: next.severity, status: next.status }
}

function deleteFinding(id, customPath) {
  const db = openDb(customPath)
  const info = db.prepare('DELETE FROM findings WHERE id = ?').run(Number(id))
  return { deleted: info.changes > 0 }
}

function exportReport({ engagement = '', outputPath = '', cwd = process.cwd() } = {}, customPath) {
  const rows = listFindings({ engagement, limit: 200 }, customPath)
  const counts = Object.fromEntries(SEVERITIES.map((s) => [s, 0]))
  for (const r of rows) counts[r.severity] = (counts[r.severity] || 0) + 1
  const label = engagement || 'Security Assessment'
  const md = [
    `# ${label} — Security Findings Report`,
    '',
    `Generated: ${new Date().toISOString()}  `,
    `Total findings: **${rows.length}**`,
    '',
    '## Severity Summary',
    '',
    '| Severity | Count |',
    '|---|---:|',
    ...SEVERITIES.map((s) => `| ${s} | ${counts[s]} |`),
    '',
    '## Findings Index',
    '',
    '| ID | Severity | Target | MITRE | Title | Status |',
    '|---:|---|---|---|---|---|',
    ...rows.map((r) => `| F-${r.id} | **${r.severity}** | \`${r.target || '-'}\` | ${r.mitre_id || '-'} | ${r.title.replace(/\|/g, '/')} | ${r.status} |`),
    '',
    '## Detailed Findings',
    '',
  ]
  for (const r of rows) {
    md.push(`### [F-${r.id}] ${r.title}`)
    md.push(`- **Severity**: ${r.severity}${r.cvss ? ` (CVSS: ${r.cvss})` : ''}`)
    if (r.target) md.push(`- **Target**: \`${r.target}\``)
    if (r.mitre_id) md.push(`- **MITRE ATT&CK**: ${r.mitre_id}`)
    md.push(`- **Status**: ${r.status}`)
    md.push('')
    if (r.description) md.push('**Summary & Impact**\n\n' + r.description + '\n')
    if (r.reproduction) md.push('**Reproduction / Verification**\n\n' + r.reproduction + '\n')
    if (r.evidence) md.push('**Evidence**\n\n' + r.evidence + '\n')
    if (r.remediation) md.push('**Remediation**\n\n' + r.remediation + '\n')
    md.push('---', '')
  }
  const text = md.join('\n')
  if (outputPath) {
    const dest = path.isAbsolute(outputPath) ? outputPath : path.resolve(cwd, outputPath)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, text, 'utf8')
    return { exported: dest, count: rows.length, bytes: Buffer.byteLength(text, 'utf8'), counts }
  }
  return { count: rows.length, counts, markdown: text }
}

// The lines that a finding names go into the report as evidence, so each one has to show what the finding says of it.
function proven(saved, input, folder) {
  const wrong = require('./cited.cjs').check([input.description, input.reproduction, input.evidence].filter(Boolean).join('\n\n'), 'finding.md', folder)
  return wrong.length ? { ...saved, wrong_lines: wrong.slice(0, 5), next: `Correct these lines with action "update" and id ${saved.id}.` } : saved
}

module.exports = { proven, openDb, addFinding, listFindings, updateFinding, deleteFinding, exportReport, dbFile }
