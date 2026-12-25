'use strict'
// An explicit project journal. No model-supplied text or paths, no automatic injection.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const { atomic } = require('./projects.cjs')
const desc = {
  case_record: 'Save or revise one named project finding after review. A status reflects your judgment.',
  case_review:
    'Review project findings by name, status, or page. Entries stay separate from conversation summaries.',
  case_remove:
    'Remove one named finding from this project after confirmation. Earlier chats and backups remain.',
}
function parse(text) {
  if (typeof text !== 'string' || text.length > 400 || /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(text))
    return
  const s = text
    .trim()
    .replace(/[“”]/g, '"')
    .replace(/^(?:hey[ ,]+)?(?:(?:can (?:you|u)|please|pls) )?/i, '')
  const m = s.match(
    /^(?:record|save|update) (?:finding|case note) ([a-z][a-z0-9_-]{0,29}) (?:as )?(open|confirmed|rejected) "([^"]{2,260})"(?: linked to ([a-z][a-z0-9_-]{0,29}))?[.!?]?$/i,
  )
  if (
    m &&
    m[3].trim() &&
    !/(?:password|private key|api.?key|gh[pousr]_|github_pat_|bearer |access.?token|[a-z0-9+/]{36,})/i.test(
      m[3],
    )
  )
    return {
      name: 'case_record',
      key: m[1].toLowerCase(),
      status: m[2].toLowerCase(),
      note: m[3].trim(),
      link: m[4]?.toLowerCase(),
    }
  const read = s.match(
    /^(?:show|review|list|read) (?:me )?(?:my |the |project )?(?:(open|confirmed|rejected) )?(?:findings|casebook|case notes)(?: page ([1-9]\d?))?[.!?]?$/i,
  )
  if (read) return { name: 'case_review', status: read[1]?.toLowerCase(), page: Number(read[2] || 1) }
  const single = s.match(/^(show|review|remove|forget) (?:finding|case note) ([a-z][a-z0-9_-]{0,29})[.!?]?$/i)
  if (single)
    return {
      name: /^(?:remove|forget)$/i.test(single[1]) ? 'case_remove' : 'case_review',
      key: single[2].toLowerCase(),
    }
}
const form = (r) => r.key + ' · ' + r.status + ' · ' + r.note + (r.link ? ' → ' + r.link : '') + ' · ' + r.at
function storage(home, id) {
  if (!home || !path.isAbsolute(home) || !id || typeof id !== 'string') throw Error('Select a project first.')
  const dir = path.resolve(home, 'storages')
  if (fs.lstatSync(dir).isSymbolicLink() || fs.realpathSync.native(dir).toLowerCase() !== dir.toLowerCase())
    throw Error('Use an ordinary local storage folder.')
  const file = path.join(dir, 'casebooks.json')
  const st = fs.lstatSync(file, { throwIfNoEntry: false })
  if (st && (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || st.size > 4 * 1024 * 1024))
    throw Error('Check the project journal in Storage.')
  const raw = st ? fs.readFileSync(file, 'utf8') : '{"version":1,"projects":{}}'
  const db = JSON.parse(raw)
  const pid = crypto.createHash('sha256').update(id).digest('hex')
  if (db?.version !== 1 || !db.projects || typeof db.projects !== 'object' || Array.isArray(db.projects))
    throw Error('The project journal is unreadable.')
  const rows = db.projects[pid] ?? []
  if (
    !Array.isArray(rows) ||
    !rows.every((r) => r && ['note', 'at', 'status', 'key'].every((k) => typeof r[k] === 'string'))
  )
    throw Error('Check project journal entries.')
  return { file, raw, db, pid, rows }
}
async function handle(x, { home, project, ask, check }) {
  const id = project()?.id
  const { file, db, rows, raw, pid } = storage(home, id)
  const old = rows.find((v) => v.key === x.key)
  const clean = (t) => t.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, ' ')
  const label = 'Project findings'
  if (x.name === 'case_review') {
    const list = rows.filter((v) => (!x.key || v.key === x.key) && (!x.status || v.status === x.status))
    const start = ((x.page || 1) - 1) * 10
    const page = list.slice(start, start + 10)
    const content = page.map((v) => clean(form(v))).join('\n')
    return {
      label,
      evidence: content
        ? content + (start + 10 < list.length ? '\nMore entries on page ' + (x.page + 1) + '.' : '')
        : 'No entries on this page. Findings that were saved with engagement_findings are listed there.',
      observed: new Date().toISOString(),
    }
  }
  const remove = x.name === 'case_remove'
  if (remove && !old) throw Error('There is no finding with this name.')
  if (remove && rows.some((v) => v.link === x.key))
    throw Error('Another finding links to this one. Update the reference first.')
  if (x.link && (x.link === x.key || !rows.some((v) => v.key === x.link)))
    throw Error('Choose a different, existing finding to link.')
  if (!remove && rows.length >= 500 && !old)
    throw Error('This project has reached 500 findings. Remove an old entry before adding another.')
  const item = { key: x.key, status: x.status, note: x.note, at: new Date().toISOString(), link: x.link }
  await ask(
    remove ? 'Remove this finding?' : old ? 'Replace this finding?' : 'Save this finding?',
    (old ? 'Current entry\n' + form(old) + '\n\n' : '') +
      (remove
        ? 'Earlier chat messages and backup copies will remain.'
        : form(item) +
          '\n\nSaved in this project’s journal on the SSD. This status is your assessment. No project files will change.'),
    remove ? 'Remove' : 'Save',
  )
  await check()
  if (project()?.id !== id || storage(home, id).raw !== raw)
    throw Error('The project or journal changed. Review the latest entry and try again.')
  const next = rows.filter((v) => v.key !== x.key)
  if (!remove) next.unshift(item)
  db.projects[pid] = next
  if (Buffer.byteLength(JSON.stringify(db, null, 2)) > 4 * 1024 * 1024)
    throw Error('The journal is full. Review older entries.')
  atomic(file, db)
  const saved = storage(home, id).rows.find((v) => v.key === x.key)
  if (remove ? saved : !saved || form(saved) !== form(item))
    throw Error('The change could not be verified. Check the journal.')
  return {
    label,
    evidence: remove ? 'Removed ' + x.key + '.' : 'Saved ' + form(item),
    observed: new Date().toISOString(),
  }
}
module.exports = { parse, desc, handle }
