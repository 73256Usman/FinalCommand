'use strict'
// What a permission question says: one plain sentence, then every value of the call on its own line.
// Nothing is left out. A value that is shortened says so.
const DO = {
  git_ops: {
    repo_create: 'Create a repository on GitHub?', init: 'Start a repository in this folder?', status: 'Check the repository for changes?', diff: 'Show what changed in the repository?',
    log: 'Read the history of the repository?', branch: 'Create or list branches?', checkout: 'Switch to another version of the files?', stash: 'Set the current changes aside?',
    clone: 'Download this repository?', stage: 'Mark the changes for the next commit?', commit: 'Commit the changes?', pull: 'Fetch the newest version into this folder?', push: 'Push the commits to the server?',
    pr_create: 'Open this pull request?', issue_create: 'Open this issue?',
  },
  doc_analytics: { sql_query: 'Run this query on the data?', extract_doc: 'Read this document?', convert_doc: 'Convert this document?', build_spreadsheet: 'Create this workbook?', build_slides: 'Create these slides?' },
  research_web: { fetch_url: 'Open this web page?', github_api: 'Look this up on GitHub?', web_search: 'Search the web?' },
  desktop_ide: { open_vscode: 'Open VS Code?', open_cursor: 'Open Cursor?', open_terminal: 'Open a terminal window?', open_folder: 'Open the folder in Explorer?' },
  workspace_undo: { undo_last: 'Undo the last changes?', undo_file: 'Undo the changes to this file?' },
  memory_search: { delete: 'Delete this memory?' },
}
const ONE = { run_app: 'Start this app?', download_app: 'Install this program?', read_document: 'Read this document?' }
const NAMES = { outputPath: 'Save as', file_path: 'File', dest: 'Into folder', ref: 'Version', setUpstream: 'Set upstream', newPageAt: 'New page at heading level', sql: 'Query', args: 'Arguments', op: 'Task', id: 'Number', url: 'Address' }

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
function show(value) {
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  if (Array.isArray(value) && value.every((x) => typeof x !== 'object')) return value.join(', ')
  return typeof value === 'object' && value ? JSON.stringify(value) : String(value)
}
function words(name, args) {
  const action = String(args.action ?? '').trim(), known = own(own(DO, name), action.toLowerCase()) || own(ONE, name)
  const [, server, tool] = /^mcp__(.+?)__(.+)$/.exec(name) || []
  const spaced = (s) => plain(s, 80).replace(/[_-]+/g, ' ').trim()
  const title = known || (server ? `Use ${spaced(server)}: ${spaced(tool)}?` : `Use ${spaced(name)}?`)
  const lines = Object.entries(args)
    .filter(([key, value]) => value !== undefined && value !== null && value !== '' && !(key === 'action' && known))
    // Further lines of a value stand further in, so they never look like a line of the question itself.
    .map(([key, value]) => `${label(key)}: ${plain(show(value), 800, true).replace(/\n/g, '\n    ')}`)
  return [title, plain(lines.join('\n'), 4000, true)]
}
module.exports = { words, plain }
