'use strict'
// Cross-domain research, document, spreadsheet, slides, SQL analytics, and persistent plan tracker.
const fs = require('node:fs'),
  path = require('node:path')
const { execFile } = require('node:child_process')
const { DatabaseSync } = require('node:sqlite')
const localTools = require('./local-tools.cjs')
const plat = require('./platform-env.cjs')

const root = path.resolve(__dirname, '..')
const pyExe = plat.pythonBin(root)
const proScript = path.join(root, 'runtime', 'python', 'fc_pro.py')
const plansDbFile = path.join(process.env.FINALCOMMAND_STATE || path.join(root, 'data'), 'plans.db')

let planDb = null
function openPlanDb(customPath) {
  const file = customPath || plansDbFile
  if (planDb && planDb._fcPath === file) return planDb
  if (planDb) { try { planDb.close() } catch {} }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db._fcPath = file
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      goal TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS plan_steps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_name TEXT NOT NULL,
      seq INTEGER NOT NULL,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
  `)
  planDb = db
  return db
}

const first = (args, ...names) => { for (const n of names) if (args[n] !== undefined && args[n] !== null && String(args[n]).trim()) return args[n] }
const titleOf = (st) => String(typeof st === 'object' && st ? first(st, 'title', 'name', 'step', 'task', 'text', 'content', 'description') ?? '' : st ?? '').trim()
// The steps as a list, however they were given: a list, a list written as text, or one step per line.
function stepsOf(value) {
  if (typeof value === 'string' && /^\s*\[/.test(value)) try { value = JSON.parse(value) } catch {}
  if (typeof value === 'string') value = value.split(/\r?\n|;/).map((s) => s.replace(/^\s*(?:[-*]|\d+[.)])\s+/, ''))
  return Array.isArray(value) ? value.filter((st) => titleOf(st)) : []
}
const STATES = { complete: 'done', completed: 'done', finished: 'done', started: 'in_progress', doing: 'in_progress', active: 'in_progress', todo: 'pending', open: 'pending' }
const state = (value) => { const s = String(value || 'done').trim().toLowerCase().replace(/[\s-]+/g, '_'); return STATES[s] || s }
function planTracker(args = {}, customPath) {
  let op = String(args.op || args.operation || 'list').trim().toLowerCase().replace(/[\s-]+/g, '_')
  if (['new', 'init', 'create_plan', 'start_plan'].includes(op)) op = 'create'
  else if (['update', 'complete', 'done', 'mark_done', 'mark', 'set', 'finish', 'complete_step', 'finish_step', 'mark_step', 'set_status', 'update_status', 'start', 'start_step', 'check'].includes(op)) {
    if (/^start/.test(op)) args = { status: 'in_progress', ...args }
    op = 'update_step'
  }
  else if (['add', 'append', 'add_task', 'add_steps', 'insert'].includes(op)) op = 'add_step'
  else if (['get', 'show', 'status', 'view', 'read', 'get_plan', 'progress'].includes(op)) op = 'summary'
  const db = openPlanDb(customPath)
  const now = new Date().toISOString()
  // Without a name it is the plan that was worked on last. The answer always says which one that was.
  const named = String(first(args, 'plan', 'name', 'plan_name', 'planName') ?? '').trim()
  const latest = () => db.prepare('SELECT name FROM plans ORDER BY updated_at DESC LIMIT 1').get()?.name || ''
  const have = () => { const all = db.prepare('SELECT name FROM plans ORDER BY updated_at DESC LIMIT 8').all().map((p) => `"${p.name}"`); return all.length ? ` There is ${all.join(', ')}.` : ' There is no plan yet. Use op "create" with plan and steps.' }
  if (op === 'create') {
    const name = named || String(first(args, 'title', 'goal') ?? '').trim().slice(0, 120)
    if (!name) return { error: 'Give the name of the plan as plan.' }
    const list = stepsOf(first(args, 'steps', 'tasks', 'items', 'step_titles') ?? args.steps ?? args.tasks ?? args.items)
    db.prepare('INSERT INTO plans(name, goal, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(name) DO UPDATE SET goal = excluded.goal, updated_at = excluded.updated_at').run(
      name, String(args.goal || '').slice(0, 1000), now, now,
    )
    if (list.length) {
      db.prepare('DELETE FROM plan_steps WHERE plan_name = ?').run(name)
      const ins = db.prepare('INSERT INTO plan_steps(plan_name, seq, title, status, notes, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      list.forEach((st, idx) => ins.run(name, idx + 1, titleOf(st).slice(0, 240), st?.status ? state(st.status) : 'pending', String(st?.notes || '').slice(0, 1000), now))
    }
    return { plan: name, steps: db.prepare('SELECT id, seq, title, status, notes FROM plan_steps WHERE plan_name = ? ORDER BY seq').all(name) }
  }
  if (op === 'update_step') {
    const name = named || latest()
    const status = state(args.status)
    const steps = db.prepare('SELECT seq, title FROM plan_steps WHERE plan_name = ? ORDER BY seq').all(name)
    if (!steps.length) return { error: `${named ? `Plan "${named}" was not found or has no steps.` : 'No plan was named.'} Nothing was changed.${have()}` }
    // A step is named by its number or by its words.
    const said = String(first(args, 'step', 'seq', 'step_number', 'number', 'id', 'step_id', 'index', 'task', 'title') ?? '').trim(), low = said.toLowerCase()
    const near = steps.filter((s) => s.title.toLowerCase().includes(low)), number = Number(/^(?:step|task|#|no\.?)?\s*(\d+)$/i.exec(said)?.[1] || 0)
    const seq = number || steps.find((s) => s.title.toLowerCase() === low)?.seq || (low && near.length === 1 ? near[0].seq : 0)
    if (!steps.some((s) => s.seq === seq)) return { error: `${said ? `"${said}" is no step of plan "${name}"` : 'No step was named'}, so nothing was changed. Give step as one of: ${steps.map((s) => `${s.seq} ${s.title.slice(0, 60)}`).join('; ')}.` }
    const info = db
      .prepare('UPDATE plan_steps SET status = ?, notes = COALESCE(?, notes), updated_at = ? WHERE plan_name = ? AND seq = ?')
      .run(status, args.notes !== undefined ? String(args.notes).slice(0, 1000) : null, now, name, seq)
    db.prepare('UPDATE plans SET updated_at = ? WHERE name = ?').run(now, name)
    return { updated: info.changes > 0, plan: name, seq, status }
  }
  if (op === 'add_step') {
    const name = named || latest()
    const one = titleOf(first(args, 'title', 'task', 'text', 'content') ?? (Number.isFinite(Number(args.step)) ? '' : args.step)), list = one ? [one] : stepsOf(first(args, 'steps', 'tasks', 'items')).map(titleOf)
    if (!list.length) return { error: 'Give the new step as title. Nothing was added.' }
    if (!name || !db.prepare('SELECT 1 FROM plans WHERE name = ?').get(name)) return { error: `Plan "${name}" not found, so nothing was added.${have()}` }
    const maxRow = db.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM plan_steps WHERE plan_name = ?').get(name)
    const seq = Number(maxRow?.m || 0) + 1
    const ins = db.prepare('INSERT INTO plan_steps(plan_name, seq, title, status, notes, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    list.forEach((title, i) => ins.run(name, seq + i, title.slice(0, 240), args.status ? state(args.status) : 'pending', String(args.notes || '').slice(0, 1000), now))
    db.prepare('UPDATE plans SET updated_at = ? WHERE name = ?').run(now, name)
    return { added: true, plan: name, seq, title: list[0], ...(list.length > 1 && { count: list.length }) }
  }
  if (op === 'list' || op === 'summary') {
    const name = named || (op === 'summary' ? String(args.title || '').trim() || latest() : '')
    if (name) {
      const p = db.prepare('SELECT * FROM plans WHERE name = ?').get(name)
      if (!p) return { error: `Plan "${name}" not found.${have()}` }
      const steps = db.prepare('SELECT seq, title, status, notes FROM plan_steps WHERE plan_name = ? ORDER BY seq').all(name)
      return { ...p, total: steps.length, done: steps.filter((s) => s.status === 'done').length, steps }
    }
    const plans = db.prepare('SELECT name, goal, updated_at FROM plans ORDER BY updated_at DESC LIMIT 20').all()
    return { plans }
  }
  return { error: 'Unknown plan_tracker op. Use: create, list, summary, update_step, or add_step.' }
}

function runProPython(payload, cwd, signal, timeoutMs = 45000) {
  return new Promise((resolve) => {
    const child = execFile(
      pyExe,
      ['-B', proScript],
      {
        cwd: cwd && fs.existsSync(cwd) ? cwd : process.cwd(),
        env: {
          ...localTools.plainEnv(),
          PYTHONUTF8: '1',
          PYTHONIOENCODING: 'utf-8',
          PYTHONDONTWRITEBYTECODE: '1',
        },
        windowsHide: true,
        timeout: Math.max(3000, Math.min(120000, Number(timeoutMs) || 45000)),
        maxBuffer: 8 * 1024 * 1024,
        signal,
      },
      (err, stdout, stderr) => {
        if (stdout && stdout.trim()) {
          try {
            const parsed = JSON.parse(stdout)
            if (typeof parsed.text === 'string' && parsed.text.length > 12000) {
              const bounded = localTools.boundStream('research_web', parsed.text, 10000)
              parsed.text = bounded.text
              if (bounded.spillPath) parsed.spillPath = bounded.spillPath
            }
            return resolve(parsed)
          } catch {}
        }
        resolve({ error: String(stderr || err?.message || 'Workbench helper failed').slice(0, 800) })
      },
    )
    child.stdin.end(JSON.stringify(payload))
  })
}

// The page that the last careful search has opened by itself, and the request it was for.
let handed = {}
const bare = (url) => String(url || '').trim().replace(/^https?:\/\/(?:www\.)?/i, '').replace(/#.*$/, '').replace(/\/$/, '')
async function researchWeb(args = {}, cwd, signal, ask, before, careful, held) {
  let action = String(args.action || '').trim().toLowerCase()
  if (['search', 'web', 'google', 'ddg', 'lookup', 'find'].includes(action)) action = 'web_search'
  else if (['arxiv', 'papers', 'paper_search', 'scholar'].includes(action)) action = 'arxiv_search'
  else if (['wiki', 'wikipedia', 'encyclopedia'].includes(action)) action = 'wiki_summary'
  else if (['fetch', 'read', 'get', 'browse', 'open', 'page', 'read_url'].includes(action)) action = 'fetch_url'
  else if (['github', 'gh', 'repo', 'github_repo', 'github_user'].includes(action)) action = 'github_api'
  if (!['web_search', 'arxiv_search', 'wiki_summary', 'fetch_url', 'github_api'].includes(action)) {
    return { error: `Unknown research_web action "${action}". Valid actions: web_search, arxiv_search, wiki_summary, fetch_url, github_api.` }
  }
  const norm = { ...args, action }
  if (!norm.query && (args.q || args.topic || args.term)) norm.query = args.q || args.topic || args.term
  // With "ask" the person has been asked and said yes, see file-access.cjs.
  const kept = /_search$|^wiki/.test(action) && require('./told.cjs').find(held, norm.query)
  if (kept && !kept.ask) return { error: require('./told.cjs').refusal(kept) }
  const query = /_search$|^wiki/.test(action) && norm.query && require('./about-me.cjs').nameless(norm.query, ask, { before })
  if (String(norm.query || '').trim() && query === '') return { error: 'This search holds only the name of a private person, and the web knows nothing about them. Nothing was sent. Ask the person who wrote the request instead.' }
  const less = query && query !== String(norm.query).replace(/\s+/g, ' ').trim()
  if (query) norm.query = query
  if (!norm.url && args.target && /^https?:\/\//i.test(String(args.target))) norm.url = args.target
  if (!norm.repo && (args.repository || args.username || args.user)) norm.repo = args.repository || args.username || args.user
  // A wrong step can hurt somebody: only pages of people who answer for them, and the best one is read at once. "How do I stop heavy bleeding" alone found
  // the bleeding of every month, and with this word the wound. A page that the person has named is theirs to choose.
  if (careful && action === 'web_search' && String(norm.query || '').trim()) Object.assign(norm, { careful, country: require('./clock.cjs').country(), query: norm.query + (careful === 'alarm' && !/emergency/i.test(norm.query) ? ' emergency' : '') })
  if (careful && action === 'fetch_url') { const site = /([\w-]+)(?:\.(?:co|com|org|net))?\.[a-z]{2,}(?=[/:?#]|$)/i.exec(String(norm.url || '').replace(/^https?:\/\//i, ''))?.[1]; norm.careful = !site || !new RegExp(`(?<![\\w-])${site}(?![\\w-])`, 'i').test(ask || '') }
  // The model opened the page that it already had once more, behind its first paragraph. Whoever listens would only wait for it. If it insists, it gets the whole page.
  if (careful && action === 'fetch_url' && handed.ask === ask && handed.url === bare(norm.url)) { handed = {}; return { url: norm.url, note: 'This page is open already: the part with its steps stands above. Go on with those steps, without saying again what you have already said. If one is missing there, open another page of the list.' } }
  let found = await runProPython(norm, cwd, signal, args.timeoutMs || 30000)
  if (careful && found?.opened_page) {
    const { opened_page: page, ...list } = found, lookup = require('./look-up.cjs'), alarm = careful === 'alarm'
    const told = [list.note, require('./page-tables.cjs').note(page.text, careful), alarm && lookup.baby(page.text, ask)].filter(Boolean).join(' ')
    handed = { ask, url: bare(page.url) }
    if (alarm) page.text = lookup.inStep(page.text)
    // The page stays last, see look() in fc_steps.py.
    found = { ...list, ...(told ? { note: told } : {}), opened_page: page }
  }
  // Without this the model said "nothing found about Anna Schulz" and left the question about the dose open.
  return less && !found?.error ? { left_out: 'The name of a private person was left out of this search, because the web knows nothing about them. Answer the question itself from these results, and do not say that nothing was found about the person.', ...found } : found
}

const KNOWN = new Set(['sql_query', 'extract_doc', 'convert_doc', 'change_pdf', 'compare_files', 'build_spreadsheet', 'build_slides', 'plan_tracker'])
// Several files for one result: a list, a wildcard, or names with a separator between them.
function several(value, base) {
  const exists = (s) => { try { return fs.statSync(path.resolve(base, s)).isFile() } catch { return false } }
  if (typeof value === 'string' && /^\s*\[/.test(value)) try { value = JSON.parse(value) } catch {}
  if (typeof value === 'string') value = !value.trim() || exists(value) ? [] : /[|;\n]/.test(value) ? value.split(/[|;\n]/) : /[*?]/.test(value) && !value.includes(',') ? [value] : value.split(',').length > 1 && value.split(',').every((s) => /[*?]/.test(s) || exists(s.trim())) ? value.split(',') : []
  if (!Array.isArray(value)) return []
  const out = []
  for (const one of value.map((s) => String(s).trim()).filter(Boolean)) {
    if (!/[*?]/.test(one)) {
      if (!exists(one)) return { error: `File not found: ${one}. Nothing was written.` }
      out.push(path.resolve(base, one))
      continue
    }
    const dir = path.resolve(base, path.dirname(one)), like = new RegExp('^' + path.basename(one).replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.') + '$', 'i')
    let names = []
    try { names = fs.readdirSync(dir).filter((n) => like.test(n) && !n.startsWith('~$')) } catch {}
    if (!names.length) return { error: `No file fits ${one}. Nothing was written.` }
    out.push(...names.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((n) => path.join(dir, n)))
  }
  return [...new Set(out)]
}
const ALSO = {
  sql_query: ['sql', 'query', 'duckdb', 'analyze_csv'], extract_doc: ['extract', 'read', 'read_doc', 'inspect', 'parse', 'pdf', 'docx', 'xlsx'],
  convert_doc: ['convert', 'pandoc', 'export_pdf', 'export_docx', 'merge', 'combine', 'join', 'merge_pdf', 'pdf_merge'],
  compare_files: ['compare', 'compare_file', 'compare_docs', 'compare_documents', 'compare_versions', 'compare_doc', 'compare_pdf', 'compare_excel', 'compare_sheets', 'compare_spreadsheets', 'compare_tables', 'diff', 'diff_files', 'file_diff', 'differences'],
  build_spreadsheet: ['spreadsheet', 'excel', 'build_xlsx', 'create_spreadsheet'], build_slides: ['slides', 'pptx', 'deck', 'build_pptx', 'create_slides'], plan_tracker: ['plan', 'planner', 'todo', 'tasks', 'checklist'],
}
// What can be done to a PDF that is there, see runtime/python/fc_pdf.py, with the other names that models give it.
const PDF = {
  keep_pages: ['keep', 'extract_pages', 'take_pages', 'select_pages', 'reorder', 'reorder_pages'], remove_pages: ['delete_pages', 'drop_pages', 'take_out_pages'],
  split: ['split_pdf', 'pdf_split', 'split_pages'], rotate: ['rotate_pages', 'rotate_pdf', 'turn', 'turn_pages'],
  fill_form: ['fill', 'fill_in', 'fill_pdf', 'fill_pdf_form', 'fill_fields', 'form', 'form_fields', 'list_fields', 'get_fields'],
  add_picture: ['add_image', 'sign', 'sign_pdf', 'signature', 'add_signature', 'stamp', 'insert_image', 'insert_picture'],
  shrink: ['compress', 'compress_pdf', 'reduce', 'reduce_size', 'optimize', 'optimise', 'smaller'], black_out: ['blackout', 'redact', 'redact_pdf', 'censor', 'remove_text'],
}
const pdfName = (x) => { const s = String(x ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_'); return Object.keys(PDF).find((k) => k === s || PDF[k].includes(s)) || '' }
// "keep_pages: 2,4" puts the pages into the change itself. Only the two changes that need nothing but pages are read this way. Pages that
// stand in both places and differ stay a mistake.
function joined(args) {
  const m = /^\s*([a-z][a-z _-]*?)[\s:=([,]+(?:pages?[\s:=([]+)?((?:\d|first\b|last\b|odd\b|even\b).*?)[\])\s.]*$/i.exec(String(args?.change ?? '').slice(0, 300)), change = m && (pdfName(m[1]) || pdfName(m[1] + '_pages'))
  if (!/^(?:keep|remove)_pages$/.test(change || '') || !/^(?:\d+|first|last|odd|even|end|to|through|and|[\s,;&+–—-])+$/i.test(m[2])) return null
  const bare = (x) => String(x ?? '').replace(/[\s[\]]+/g, ''), also = bare(args.pages)
  return also && also !== bare(m[2]) ? null : { change, pages: m[2] }
}
const pdfWork = (args) => pdfName(args?.change) || joined(args)?.change || ''
// The change that a call asks for. It can stand in the name of the action too: {"action": "split", "file": "contract.pdf"}.
function pdfChange(args = {}) {
  const said = String(args?.action || '').trim().toLowerCase()
  if (KNOWN.has(said) && said !== 'change_pdf') return ''
  if (/^(?:change|edit|modify|update)_?pdf$|^pdf_(?:change|edit|tools?)$/.test(said)) return pdfWork(args) || String(args.change || 'none')
  return ['file', 'file_path', 'path', 'input', 'inputPath', 'source'].some((k) => /\.pdf\s*$/i.test(String(args?.[k] ?? ''))) ? pdfWork(args) || pdfName(said) : ''
}
// The two versions of a comparison, the older one first: file and other, a list, or "old.docx|new.docx".
function pair(args = {}) {
  const other = first(args, 'other', 'otherFile', 'other_file', 'file2', 'file_2', 'second', 'newer', 'new', 'newFile', 'new_file', 'after', 'right', 'b', 'with', 'compareTo', 'compare_to', 'compare_with')
  let file = first(args, 'file', 'file1', 'file_1', 'older', 'old', 'oldFile', 'old_file', 'before', 'left', 'a', 'file_path', 'path'), list = args.files ?? args.paths
  if (typeof list === 'string' && /^\s*\[/.test(list)) try { list = JSON.parse(list) } catch {}
  if (typeof list === 'string') list = list.split(/[|;\n]/)
  if (!Array.isArray(list) && !other) list = Array.isArray(file) ? file : typeof file === 'string' && file.includes('|') ? file.split('|') : list
  list = Array.isArray(list) ? list.map((x) => String(x).trim()).filter(Boolean) : []
  return list.length ? (other && list.length === 1 ? [list[0], String(other)] : list) : [file, other].filter((x) => x !== undefined && x !== null).map((x) => String(x).trim())
}
const meant = (args) => {
  if (pdfChange(args)) return 'change_pdf'
  const said = String(args?.action || '').trim().toLowerCase(), known = Object.keys(ALSO).find((k) => ALSO[k].includes(said))
  // "build_sp readspreadsheet" with sheets in the call. A name that speaks of taking something out is left to the message about it.
  return known || (changing(args) ? 'build_spreadsheet' : !KNOWN.has(said) && Array.isArray(args?.sheets) && /build|spreadsheet/.test(said) && !/edit|updat|append|delet|replac|modif|fill|add/.test(said) ? 'build_spreadsheet' : said)
}
// {"action": "edit", "file": "budget.xlsx", "sheets": [...]} gives whole sheets, so these are written and all others stay.
function changing(args) {
  let sheets = args?.sheets
  if (typeof sheets === 'string') try { sheets = JSON.parse(sheets) } catch {}
  return /^(?:edit|update|modify|change|add|append|insert)(?:[_ -]?(?:sheets?|spreadsheet|workbook|xlsx|excel|rows?))?$/i.test(String(args?.action || '').trim()) && Array.isArray(sheets) && sheets.length > 0 && sheets.every((s) => s && typeof s === 'object' && Array.isArray(s.rows)) &&
    /\.xls[xm]$/i.test(String(first(args, 'outputPath', 'output', 'output_path', 'path', 'file', 'file_path') ?? ''))
}
// The file that a call writes, under every name that models give it. "path" is the result when a source is there already.
// Models forget where the changed PDF goes. The person was then asked to allow a step that could only fail. It goes beside the original.
const BESIDE = { keep_pages: '_pages', remove_pages: '_pages', split: '_parts', rotate: '_turned', fill_form: '_filled', add_picture: '_signed', shrink: '_small', black_out: '_blacked_out' }
function beside(args) {
  const change = pdfChange(args), file = String(first(args, 'file', 'file_path', 'path', 'input', 'inputPath', 'source') ?? '').trim(), values = first(args, 'values', 'fields')
  if (!Object.hasOwn(BESIDE, change) || !/\.pdf$/i.test(file) || (change === 'fill_form' && (!values || (typeof values === 'object' && !Object.keys(values).length) || /^\s*(?:\{\s*\}|\[\s*\])\s*$/.test(String(values))))) return ''
  return file.slice(0, -4) + BESIDE[change] + (change === 'split' ? '' : '.pdf')
}
// What a change of a PDF still needs. Without it the step can only fail, so nobody is asked to allow it.
function lacks(args = {}) {
  const change = pdfChange(args), bare = (...keys) => { const v = first(args, ...keys); return v === undefined || v === null || (Array.isArray(v) ? !v.length : !String(v).trim()) }
  if (!change) return ''
  // The file of the call itself, so that a model can copy the line as it stands.
  const like = (name) => ` Example: ${JSON.stringify({ action: 'change_pdf', file: String(first(args, 'file', 'file_path', 'path', 'input', 'inputPath', 'source') ?? 'report.pdf'), change: name, pages: bare('pages') ? '2,4' : String(args.pages), outputPath: output({ ...args, action: 'change_pdf', change: name }) || 'new.pdf' })}`
  const need = !Object.hasOwn(PDF, change) ? `change has to be one of: ${Object.keys(PDF).join(', ')}. Words, pages and values go into their own fields, such as texts. To put several files into one, use convert_doc.${like('keep_pages')}`
    : /^(?:keep|remove)_pages$/.test(change) && bare('pages') && !joined(args) ? 'Say which pages as pages, such as "1-3, 7".' + like(change)
    : change === 'add_picture' && bare('picture', 'image', 'imagePath', 'signature') ? 'Give the path of the picture as picture.'
    : change === 'black_out' && bare('texts') ? 'Say what has to go as texts, such as ["Anna Berg", "DE89 3704 0044 0532 0130 00"].' : ''
  return need && need + ' Nothing was written.'
}
// The questions, the rules of the person and the tool itself all have to mean the same file.
function output(args = {}) {
  const action = meant(args), to = ['outputPath', 'output', 'output_path', 'outputFile', 'output_file', 'out', 'destination', 'dest', 'destinationPath', 'target', 'targetPath', 'saveAs', 'save_as']
  if (action === 'compare_files') return String(first(args, ...to) ?? '')
  if (action === 'change_pdf') return String(first(args, ...to) ?? (first(args, 'file', 'file_path', 'inputPath', 'input', 'source') ? args.path : '') ?? '').trim() || beside(args)
  if (action === 'convert_doc') return String(first(args, ...to) ?? (first(args, 'file', 'files', 'file_path', 'inputPath', 'input', 'source', 'sourcePath') ? args.path : '') ?? '')
  return /^build_/.test(action) ? String(first(args, ...to, 'path', 'file', 'file_path') ?? '') : ''
}
// "append" with only the new row: the sheet would hold this one row and nothing else.
function rowless(sheets, file) {
  let old
  try { old = require('./defects.cjs').grids(file) } catch { return '' }
  const text = (v) => String(v ?? '').trim().toLowerCase(), K = require('./kept-sheets.cjs')
  for (const s of sheets) {
    const was = old.find((o) => text(o.name) === text(String(s.name ?? '').slice(0, 31)))
    if (!was || !Array.isArray(s.rows) || was.rows.size < 3) continue
    const had = K.written(was), before = new Set(K.lines(had).data.map(([, k]) => k)), now = K.lines(s).data.map(([, k]) => k)
    if (before.size > 1 && now.length && now.length < before.size / 2 && !now.some((k) => before.has(k) || k === text(had.headers?.[0])))
      return `Nothing was changed. A sheet in this call replaces the sheet of that name, and "${s.name}" would lose its ${had.rows.length} rows: ${JSON.stringify([had.headers || [], ...had.rows]).slice(0, 1500)}. Send the sheet with all its rows, the old and the new ones. The other sheets stay as they are.`
  }
  return ''
}
async function docAnalytics(args = {}, cwd, signal, wish = {}) {
  let action = meant(args)
  // Writing is something else than reading. Quietly reading instead would look like success.
  if (/write|edit|creat|updat|append|save|delet|replac|modif|fill/.test(action) && !KNOWN.has(action)) return { error: `doc_analytics has no action "${action}", so nothing was written. For a new Word or PDF file write the text as .md and use convert_doc. For .xlsx use build_spreadsheet, for .pptx build_slides. To change an existing .docx, .xlsx or .pptx use edit on it with the lines as read shows them. That keeps its formulas, sheets and design.` }
  // A model that names a parameter as the action means the action that has this parameter.
  else if (!KNOWN.has(action) && args.file && (require('./document-search.cjs').OPENS.test(String(args.file)) || /\.(?:png|jpe?g|webp|bmp|tiff?|md|txt)$/i.test(String(args.file))) && !args.query && !args.to) action = 'extract_doc'
  else if (!KNOWN.has(action) && args.query && /^\s*(?:select|with|describe|summarize|show)\b/i.test(String(args.query))) action = 'sql_query'
  if (action === 'plan_tracker') return planTracker(args)
  if (!['sql_query', 'extract_doc', 'convert_doc', 'change_pdf', 'compare_files', 'build_spreadsheet', 'build_slides'].includes(action)) {
    return { error: `Unknown doc_analytics action "${action}". Valid actions: sql_query, extract_doc, convert_doc, change_pdf, compare_files, build_spreadsheet, build_slides, plan_tracker.` }
  }
  const base = cwd && fs.existsSync(cwd) ? cwd : process.cwd()
  const payload = { ...args, action }, to = output(args)
  if (to) payload.outputPath = to
  // The source and the result under the names that models give them. "path" is the result when a source is there already.
  if (/^(?:sql_query|extract_doc|convert_doc|change_pdf)$/.test(action)) {
    if (!payload.file && !(Array.isArray(args.files) ? args.files.length : args.files)) {
      const from = first(args, 'file_path', 'filePath', 'sourcePath', 'source_path', 'source', 'inputPath', 'input_path', 'input', 'inputFile', 'input_file', 'filename', 'fileName', 'document', 'path')
      if (from && from !== payload.outputPath) payload.file = from
    }
    if (action !== 'sql_query' && !payload.file && !(Array.isArray(payload.files) ? payload.files.length : payload.files)) return { error: `${action} needs the document. Give its path as file. Nothing was ${action === 'extract_doc' ? 'read' : 'written'}.` }
  } else if (!payload.file && args.file_path) payload.file = args.file_path
  if (action === 'convert_doc') {
    if (/\.(?:pdf|docx)$/i.test(payload.outputPath || '') && require('./wish.cjs').single(wish.ask, payload.outputPath)) payload.onePage = true
    const many = several(payload.files ?? payload.file ?? payload.inputPath ?? payload.input, base)
    if (many.error) return many
    if (many.length) (payload.files = many), (payload.file = many[0])
  }
  if (action === 'extract_doc' && !payload.file) {
    const many = several(payload.files, base)
    if (many.error) return { error: many.error.replace('written', 'read') }
    if (many.length > 1) return { error: 'extract_doc reads one document at a time, so nothing was read. Call it once for each of them, with its path as file.' }
    payload.file = many[0] ?? payload.files
  }
  if (action === 'compare_files') {
    const two = pair(args)
    if (two.length !== 2) return { error: `compare_files needs two files and got ${two.length === 1 ? 'only one' : two.length || 'none'}: file is the older version and other the newer one.${two.length > 2 ? ' Compare more than two one pair after the other.' : ''}` }
    ;[payload.file, payload.other] = two
    delete payload.files
  }
  if (action === 'change_pdf') {
    payload.change = pdfChange(args)
    payload.pages = joined(args)?.pages ?? args.pages
    payload.picture = first(args, 'picture', 'image', 'imagePath', 'signature')
    payload.values = first(args, 'values', 'fields')
  }
  for (const k of ['file', 'inputPath', 'input', 'outputPath', 'output', 'path', 'picture', 'other']) {
    if (payload[k] && typeof payload[k] === 'string' && !path.isAbsolute(payload[k])) {
      payload[k] = path.resolve(base, payload[k])
    }
  }
  if (action === 'extract_doc' && (require('./document-search.cjs').OPENS.test(payload.file || '') || /\.(?:png|jpe?g|webp|bmp|tiff?)$/i.test(payload.file || ''))) {
    if (!fs.existsSync(payload.file)) return { error: `File not found: ${payload.file}` }
    try {
      return { document: await require('./document-search.cjs').view(payload.file, { pages: args.pages ?? args.page, find: args.find ?? args.query ?? args.search }, signal) }
    } catch (e) {
      return { error: e.message }
    }
  }
  if (action === 'build_spreadsheet' && payload.sheets) {
    // The call itself is locked, and the steps below take charts out of the sheets.
    payload.sheets = require('./sheet-extras.cjs').listed(structuredClone(payload.sheets))
    if (!Array.isArray(payload.sheets) || !payload.sheets.some((s) => s && typeof s === 'object' && !Array.isArray(s))) return { error: 'sheets has to be a list of {name, headers, rows}, so nothing was made. Example: sheets=[{"name":"Summary","headers":["Metric","Value"],"rows":[["Revenue",450000]]}]' }
    payload.sheets = payload.sheets.filter((s) => s && typeof s === 'object' && !Array.isArray(s))
    let had = 0
    try { if (payload.outputPath && fs.existsSync(payload.outputPath)) had = require('./defects.cjs').book(payload.outputPath)?.charts || 0 } catch {}
    require('./sheet-charts.cjs').take(payload, wish.orders ? `${wish.ask}\n${wish.orders}` : wish.ask, had)
    const extras = require('./sheet-extras.cjs'), unknown = extras.unknown(payload.sheets)
    payload.sheets = extras.inside(payload)
    const K = require('./kept-sheets.cjs'), alter = changing(args), whole = K.join(payload.sheets, payload.outputPath || '', { ask: wish.ask, since: wish.since, edit: alter })
    if (alter || whole) { const few = rowless(payload.sheets, payload.outputPath); if (few) return { error: few } }
    if (whole) payload.sheets = whole.sheets
    const aligned = require('./row-shift.cjs').align(payload.sheets), formula = (v) => { const x = typeof v === 'string' && require('./sheet-sums.cjs').spelled(v); return x ? '=' + x : v }
    for (const s of payload.sheets) if (Array.isArray(s?.rows)) s.rows = s.rows.map((r) => (Array.isArray(r) ? r.map(formula) : r && typeof r === 'object' ? Object.fromEntries(Object.entries(r).map(([k, v]) => [k, formula(v)])) : r))
    let moved = []
    try { if (payload.outputPath && fs.existsSync(payload.outputPath)) moved = require('./new-row-place.cjs').place(payload.sheets, require('./defects.cjs').grids(payload.outputPath)) } catch {}
    if (whole) K.follow(whole)
    const form = require('./sheet-form.cjs'), S = require('./sheet-sums.cjs'), first = S.settle(payload.sheets, wish.totals, wish.ask), passed = form.passes(payload.outputPath || '')
    // Whatever way a call took to get here, a formula that no program can work out never stands in a file.
    const sums = !first.odd && (passed || (!first.lost.length && S.faults(first.sheets).length)) ? form.rescue(payload.sheets, wish.totals, wish.ask) : first
    if (sums.odd) return { error: `Nothing was written. ${sums.odd}` }
    if (sums.lost.length) return { error: `There are no numbers to add up for ${sums.lost.slice(0, 6).join(', ')}, so nothing was written. ABOVE means the numbers over the cell in the same column, LEFT the numbers before it in the same row. Put the formula into the column or row that holds the numbers.` }
    if (whole) {
      payload.keepSheets = whole.kept.map((s) => s.name)
      payload.patch = K.changes(sums.sheets, whole)
      const stays = (s) => payload.keepSheets.some((k) => String(s?.name ?? s).slice(0, 31).toLowerCase() === k.toLowerCase()), about = (s) => !payload.keepSheets.some((k) => s.startsWith(k + '!') || s.startsWith(k + ':'))
      sums.sheets = sums.sheets.filter((s) => !stays(s)), sums.fixed = sums.fixed.filter(about), sums.added = sums.added.filter(about)
    }
    const file = payload.outputPath || '', again = require('./sheet-again.cjs').merge(file, sums.sheets)
    if (again.error) return { error: again.error }
    payload.sheets = again.sheets
    const results = require('./sheet-results.cjs'), before = file && fs.existsSync(file) ? results.inFull(file) : ''
    const done = await runProPython(payload, base, signal, args.timeoutMs || 45000)
    if (done?.created) {
      await results.fill(done.created, signal).catch(() => {}), (done.nowHolds = results.table(done.created))
      const looks = /\b(?:format|currency|look|style|dates?|percent)/i.test(wish.ask || '') && results.looks(done.created)
      if (looks) done.shownAs = `Excel shows these cells with their format: ${looks}`
      // The same workbook again: the model waits for something that is there already.
      if (before && before === results.inFull(done.created)) done.sameAsBefore = 'The file held exactly these values, formulas and formats before this call, so nothing is different now. Do not send it again. If one thing of the request is still missing, do only that one. Otherwise the work is done: answer the person now, with the results from nowHolds.'
    }
    if (done?.created) require('./sheet-again.cjs').keep(done.created, payload.sheets)
    if (done?.created && again.note) done.kept = again.note
    if (done?.created && whole) done.sheetsKept = `${payload.keepSheets.map((k) => `"${k}"`).join(', ')} ${payload.keepSheets.length > 1 ? 'were not in this call and stay in the file as they were' : 'was not in this call and stays in the file as it was'}${payload.patch.length ? `, except that these formulas now fit the new rows: ${payload.patch.slice(0, 8).map((p) => `${p.sheet}!${p.cell} ${p.formula}`).join('; ')}` : ''}`
    if (done?.created && aligned.length) done.aligned = aligned.join('; ')
    if (done?.created && moved.length) done.moved = moved.join('; ')
    const left = done?.created && require('./given.cjs').hint(require('./defects.cjs').grids(done.created), wish.ask)
    if (left) done.missing = left
    if (sums.gone?.length && done?.created) done.emptied = form.told(sums.gone)
    if (unknown.length && done?.created) done.notMade = `${unknown.join(', ')}: this tool does not make that, so it is not in the file. Add it with run_python and openpyxl if the request needs it`
    if (sums.added.length && done?.created) done.added = `These were missing and were filled in: ${sums.added.slice(0, 12).join('; ')}`
    return sums.fixed.length && done?.created ? { ...done, corrected: `These formulas were wrong and were put right: ${sums.fixed.slice(0, 12).join('; ')}${sums.fixed.length > 12 ? ` and ${sums.fixed.length - 12} more` : ''}` } : done
  }
  if (action === 'build_slides') {
    const want = require('./deck-wish.cjs'), ask = `${wish.ask || ''}\n${wish.end || ''}`, two = require('./deck-tints.cjs').tints(ask)
    Object.assign(payload, { look: two?.look || want.look(ask), second: two?.second || '', count: want.count(wish.ask), over: want.over(wish.ask), since: (wish.since || 0) / 1000 })
  }
  // A long PDF with many pictures takes its time, and so do two long files.
  // Said by the app alone: the files that a query without a question may read.
  delete payload.only
  if (action === 'sql_query' && wish.only) payload.only = wish.only
  const done = await runProPython(payload, base, signal, args.timeoutMs || (/^(?:change_pdf|compare_files)$/.test(action) ? 120000 : 45000))
  if (!done?.beyond) return done
  require('./harmless.cjs').refuse(String(args.sql || args.query || '').trim(), 'sql')
  return { error: 'Nothing was read or changed. This query does more than read data files of the project, and the user has to allow that. Send exactly the same query once more, then the user is asked.' }
}

// The model writes the path of a result into its answer as it stands here, and nobody wants to read C:\Users\... there. A file of the project is
// told by its short name, which every later step finds again. A file anywhere else keeps its full path.
function near(done, folder, at = path) {
  if (!done || typeof done !== 'object' || !folder) return done
  const root = at.resolve(folder), out = { ...done }
  const short = (f) => {
    const r = typeof f === 'string' && at.isAbsolute(f) ? at.relative(root, f) : ''
    return !r || at.isAbsolute(r) || /^\.\.(?:[\\/]|$)/.test(r) ? f : r.split(at.sep).join('/')
  }
  for (const k of ['created', 'converted']) if (out[k]) out[k] = Array.isArray(out[k]) ? out[k].map(short) : short(out[k])
  // An error names the file in the middle of a sentence, and Python doubles every backslash.
  const parts = root.split(/[\\/]+/).filter(Boolean).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (typeof out.error === 'string' && parts.length) out.error = out.error.replace(new RegExp(`(?<![\\w.:\\\\/-])${/^[\\/]/.test(root) ? '[\\\\/]+' : ''}${parts.join('[\\\\/]+')}[\\\\/]+(?=[^\\s\\\\/'"])`, at.sep === '\\' ? 'gi' : 'g'), '')
  return out
}

module.exports = { researchWeb, near, docAnalytics, planTracker, meant, output, pdfChange, pair, lacks }
