'use strict'
// What a permission question says: one plain sentence, then every value of the call on its own line.
// Nothing is left out. A value that is shortened says so.
const DO = {
  git_ops: {
    repo_create: 'Create a repository on GitHub?', init: 'Start a repository in this folder?', status: 'Check the repository for changes?', diff: 'Show what changed in the repository?',
    log: 'Read the history of the repository?', branch: 'Create or list branches?', checkout: 'Switch to another version of the files?', stash: 'Set the current changes aside?', stash_pop: 'Bring back the changes that were set aside?', revert: 'Take back a commit or a file?',
    clone: 'Download this repository?', stage: 'Mark the changes for the next commit?', commit: 'Commit the changes?', merge: 'Merge another branch into this one?', fetch: 'Look up what is new on the server?', pull: 'Fetch the newest version into this folder?', push: 'Push the commits to the server?',
    pr_create: 'Open this pull request?', issue_create: 'Open this issue?',
  },
  doc_analytics: { sql_query: 'Run this query on the data?', extract_doc: 'Read this document?', convert_doc: 'Convert this document?', change_pdf: 'Change this PDF?', compare_files: 'Compare these two files?', build_spreadsheet: 'Create this spreadsheet?', build_slides: 'Create these slides?' },
  research_web: { fetch_url: 'Open this web page?', github_api: 'Look this up on GitHub?', web_search: 'Search the web?' },
  desktop_ide: { open: 'Open this?', open_vscode: 'Open VS Code?', open_cursor: 'Open Cursor?', open_terminal: 'Open a terminal window?', open_folder: 'Open the folder in Explorer?' },
  workspace_undo: { undo_last: 'Undo the last changes?', undo_file: 'Undo the changes to this file?' },
  memory_search: { delete: 'Delete this memory?' },
}
// What a change to a PDF does, in the words of the person.
const PDF = {
  keep_pages: 'Make a PDF of these pages?', remove_pages: 'Take these pages out of the PDF?', split: 'Split this PDF into several files?', rotate: 'Turn pages of this PDF?',
  fill_form: 'Fill in this PDF form?', add_picture: 'Put this picture into the PDF?', shrink: 'Make this PDF smaller?', black_out: 'Take this text out of the PDF for good?',
}
const ONE = { run_app: 'Start this app?', download_app: 'Install this program?', read_document: 'Read this document?' }
const NAMES = { outputPath: 'Save as', file_path: 'File', dest: 'Into folder', ref: 'Version', setUpstream: 'Set upstream', newPageAt: 'New page at heading level', near: 'Next to', other: 'With', texts: 'Text to take out', widthCm: 'Width in cm', maxMB: 'At most, in MB', sql: 'Query', args: 'Arguments', op: 'Task', id: 'Number', url: 'Address' }

// Signs that nobody can see or that turn the text around are taken out, and wide gaps closed, so nothing can hide.
function plain(value, max, lines = false) {
  let s = String(value).replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]+/g, ' ')
  s = lines ? s.replace(/\t/g, '    ').replace(/(\S) {9,}/g, '$1        ').replace(/\n(?:[ ]*\n){2,}/g, '\n\n').trim() : s.replace(/[\t\n]+/g, ' ')
  return s.length > max ? s.slice(0, max) + ' … (' + (s.length - max) + ' more characters)' : s
}
const label = (key) => {
  const s = NAMES[key] || plain(key, 60).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_+/g, ' ').trim()
  return s.charAt(0).toUpperCase() + s.slice(1)
}
const own = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined)
const flat = (x) => x === null || x === undefined || typeof x !== 'object'
const cell = (x) => (x === null || x === undefined ? '' : typeof x === 'boolean' ? (x ? 'yes' : 'no') : plain(x, Infinity))
const row = (list) => list.map(cell).join(' | ')
const inside = (text) => text.replace(/^(?=.)/gm, '  ')
// Tables become rows, lists and settings become lines. Nobody should have to read brackets to say yes or no.
function show(value, deep = 0) {
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  if (flat(value)) return String(value ?? '')
  if (deep > 5) return JSON.stringify(value)
  if (!Object.keys(value).length) return 'none'
  if (!Array.isArray(value)) {
    const list = Object.entries(value).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => [k, show(v, deep + 1), v])
    // Column names that the table below repeats as its first row are said once.
    return list.filter(([, text, v]) => flat(v) || !list.some(([, other]) => other.startsWith(text + '\n'))).map(([k, text, v]) => pair(k, text, v)).join('\n')
  }
  if (value.every(flat)) return value.map(cell).join(deep ? ' | ' : ', ')
  if (value.every((x) => Array.isArray(x) && x.every(flat))) return value.map(row).join('\n')
  if (value.length > 1 && value.every((x) => !flat(x) && !Array.isArray(x) && Object.values(x).every(flat))) {
    const keys = [...new Set(value.flatMap(Object.keys))]
    return [row(keys), ...value.map((x) => row(keys.map((k) => own(x, k))))].join('\n')
  }
  return value.map((x) => show(x, deep + 1)).join('\n\n')
}
function pair(key, text, value) {
  return !flat(value) && text.includes('\n') ? `${label(key)}:\n${inside(text)}` : `${label(key)}: ${text}`
}
// Some models send the tables and slides as text.
const opened = (key, value) => {
  if (!/^(?:sheets|slides)$/.test(key) || typeof value !== 'string') return value
  try { return JSON.parse(value) } catch { return value }
}
// What leaves this PC with a call, when its values do not show it.
function leaves(name, args) {
  if (name === 'sec_cli' && /^osv-scanner(?:\.exe)?$/i.test(String(args.tool || args.name || args.binary || '').trim()) && !/--(?:offline|version|help)(?![\w=-])/.test(String(args.args))) return '\nPackage names and versions are sent to osv.dev and deps.dev, also those of private packages.'
  if (name === 'net_recon' && /^(?:ip_intel|intel|whois|rdap|rdns|ip_lookup|lookup)$/i.test(String(args.action || '').trim())) return '\nA public address is sent to a name server and to arin.net.'
  return ''
}
// The window shows long values shortened. A phone, where the person can scroll, asks for more of them.
function words(name, args, { one = 800, all = 4000 } = {}) {
  const action = name === 'doc_analytics' ? require('./pro-workbench.cjs').meant(args) : name === 'desktop_ide' ? require('./dev-workbench.cjs').ideAction(args) : String(args.action ?? '').trim(), known = (action === 'change_pdf' && own(PDF, require('./pro-workbench.cjs').pdfChange(args))) || own(own(DO, name), action === 'stash' && /^(?:pop|apply)$/i.test(args.op || args.name) ? 'stash_pop' : action.toLowerCase()) || own(ONE, name)
  const [, server, tool] = /^mcp__(.+?)__(.+)$/.exec(name) || []
  const spaced = (s) => plain(s, 80).replace(/[_-]+/g, ' ').trim()
  const title = known || (server ? `Use ${spaced(server)}: ${spaced(tool)}?` : `Use ${spaced(name)}?`)
  // Where a changed PDF goes when the model did not say it.
  const to = action === 'change_pdf' && !args.outputPath && require('./pro-workbench.cjs').output(args)
  const lines = Object.entries(to ? { ...args, outputPath: to } : args)
    .filter(([key, value]) => value !== undefined && value !== null && value !== '' && !(key === 'action' && known))
    // Further lines of a value stand further in, so they never look like a line of the question itself.
    .map(([key, value]) => {
      const v = opened(key, value), text = plain(show(v), one, true)
      return `${label(key)}:${!flat(v) && text.includes('\n') ? '\n    ' : ' '}${text.replace(/\n/g, '\n    ')}`
    })
  return [title, plain(lines.join('\n'), all, true) + leaves(name, args)]
}
module.exports = { words, plain }
