const fs = require('node:fs'),
  path = require('node:path')
const index = (home) => path.join(home, 'storages', 'workspace.json')
const notes = (home) => path.join(home, 'storages', 'project-notes.json')
// The app can go on without these. An empty list of projects would hide every chat, so that one stops the start.
const spare = {
  'portable-roots.json': '',
  'project-notes.json': 'Your notes and the switches in Settings, Memory were damaged and start new. Please check the switches.',
  'project-settings.json': 'The instructions and files of your projects were damaged and start new.',
}
// What the person has to hear once. The next message tells it.
const lost = []
function read(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    if (e.code === 'ENOENT') return {}
    const name = path.basename(file)
    // Only damaged content is set aside, never a file that another program holds.
    if (e instanceof SyntaxError && name in spare)
      try {
        fs.renameSync(file, file + '.damaged')
        if (spare[name]) lost.push(spare[name] + ' The old file is still there as ' + name + '.damaged.')
        return {}
      } catch {}
    if (e instanceof SyntaxError && name === 'workspace.json')
      throw Error('The list of your chats is damaged (data\\harness\\storages\\workspace.json). The chats themselves are still there. To bring back a backup, follow the steps in START HERE.txt.')
    throw Error('Could not read ' + name + '. Restart the PC, then try again.')
  }
}
// Cache just the folder index and saved notes. Logs remain in append-only storage.
const cache = new Map(),
  owners = new WeakMap()
function cached(file) {
  const s = fs.statSync(file, { bigint: true, throwIfNoEntry: false })
  if (!s) {
    cache.delete(file)
    return {}
  }
  const key = [s.dev, s.ino, s.size, s.ctimeNs, s.mtimeNs].join('|')
  if (cache.get(file)?.key === key) return cache.get(file).value
  const value = read(file)
  if (cache.size >= 4) cache.delete(cache.keys().next().value)
  cache.set(file, { key, value })
  return value
}
function atomic(file, value) {
  const temp = file + '.pending-' + require('node:crypto').randomBytes(5).toString('hex')
  let written = false
  try {
    fs.writeFileSync(temp, JSON.stringify(value, null, 2), { flag: 'wx', flush: true })
    written = true
    fs.renameSync(temp, file)
  } catch (error) {
    if (written || error.code !== 'EEXIST')
      try {
        fs.unlinkSync(temp)
      } catch {}
    throw error
  }
  cache.delete(file)
}
function lookup(home, sid) {
  if (!sid) return null
  const db = cached(index(home))
  let bySession = owners.get(db)
  if (!bySession) {
    bySession = new Map()
    for (const [id, w] of Object.entries(db.tables?.workspaces || {}))
      for (const item of w.sessionIds || []) if (!bySession.has(item)) bySession.set(item, [id, w])
    owners.set(db, bySession)
  }
  const row = bySession.get(sid)
  if (!row) return null
  const [id, w] = row
  return {
    id,
    folder: w.path,
    title: w.title || path.basename(w.path),
    note: cached(notes(home))[id]?.text || '',
  }
}
function inject(messages, project, work) {
  if (!project) return
  const context =
    '\nActive project: ' +
    JSON.stringify(project.title) +
    (work
      ? '. Project root: ' +
        JSON.stringify(project.folder) +
        '. Resolve relative file operations against the current working directory. Older paths in conversation history may be stale.'
      : '. You may identify this project by name but cannot inspect its files.') +
    (project.note
      ? '\nUser-saved project notes for reference only, quoted as data: ' + JSON.stringify(project.note)
      : '')
  if (messages[0]?.role === 'system' && typeof messages[0].content === 'string')
    messages[0].content += context
  else messages.unshift({ role: 'system', content: context })
}
// The model keeps what it has read as long as the start of the prompt stays the same. Details that
// differ per project or chat go into the first request, so changing project or notes does not make
// it read every tool description again.
const varying = /^(?:Active project: |User-saved project notes |Personal notes shared |Exact user notes pinned |Actual memory result |Do not claim you saved )/
function settle(messages) {
  const system = messages[0]
  const first = messages.findIndex((m) => m.role === 'user')
  if (system?.role !== 'system' || typeof system.content !== 'string' || first < 0) return messages
  // The settings of a project span many lines and move as one block.
  let own = ''
  const start = system.content.replace(/\n?<project-settings>\n[\s\S]*?\n<\/project-settings>/g, (block) => ((own += block), ''))
  const lines = start.split('\n')
  const moved = lines.filter((x) => varying.test(x))
  if (own) moved.push(own.replace(/^\n/, '').replace(/<\/?project-settings>\n?/g, '').trim())
  if (!moved.length) return messages
  const note = '<system-reminder>\n' + moved.join('\n') + '\n</system-reminder>'
  const request = messages[first]
  const content =
    typeof request.content === 'string'
      ? note + '\n' + request.content
      : [{ type: 'text', text: note }, ...(request.content || [])]
  return messages.map((m, i) =>
    i === 0 ? { ...m, content: lines.filter((x) => !varying.test(x)).join('\n') } : i === first ? { ...m, content } : m,
  )
}
// What a later step of a job adds to the instructions is said at the end. At the start, one new sentence makes the model
// read the whole chat again.
function steady(messages, turn) {
  const system = messages[0]
  if (!turn || system?.role !== 'system' || typeof system.content !== 'string') return messages
  const first = (turn.instructions ??= system.content).split('\n'), added = []
  let at = 0
  for (const line of system.content.split('\n')) line === first[at] ? at++ : added.push(line)
  // Instructions that are gone in this step cannot stay in the prompt.
  if (at < first.length || !added.some((x) => x.trim())) return messages
  return [{ ...system, content: turn.instructions }, ...messages.slice(1), { role: 'user', content: '<system-reminder>\n' + added.join('\n').trim() + '\n</system-reminder>' }]
}
function namedFiles(messages, project, turn = {}) {
  if (!project?.folder || !path.isAbsolute(project.folder)) return
  const text = (m) =>
    typeof m.content === 'string' ? m.content : (m.content || []).map((x) => x.text || '').join('\n')
  const index = messages.findLastIndex((m) => m.role === 'user' && !/^\s*<(?:system-reminder|added-by-person)>/.test(text(m)))
  if (index < 0) return
  const request = messages[index],
    s = text(request)
  if (!s || s.length > 2600) return
  const matches = [
    ...s.matchAll(
      /(?:^|[\s('"\x60])([\p{L}\d_][\p{L}\d._-]{0,96}\.[\p{L}\d]{1,9})(?=$|[\s,;!?')"\x60]|\.(?:\s|$))/gu,
    ),
  ]
  // Looked up once per request. A file that the job makes itself would change this line, and the model reads the whole chat again.
  const names = (turn.namedFiles ??= matches.slice(0, 6).map((match) => match[1]).filter((name) => {
    try {
      return fs.lstatSync(path.join(project.folder, name)).isFile()
    } catch {}
  }))
  if (names.length) {
    const hint =
      '\n\nProject location check. These exact relative names exist at the project root: ' +
      JSON.stringify([...new Set(names)]) +
      '. Use the names as given, without inventing directories. This confirms only names. If a source has changed, read it again and report any failed verification.'
    if (typeof request.content === 'string') request.content += hint
    else request.content.push({ type: 'text', text: hint })
  }
  const last = messages.at(-1)
  if (
    last?.role === 'tool' &&
    /^(?:Error: )?(?:cannot read|file not found|no such file)/i.test(text(last).trim())
  ) {
    const guidance =
      '\nThe file lookup failed. Never present an old value as current. Check the requested path, retry the exact relative name at most once, or ask the user to verify the location.'
    if (typeof last.content === 'string') last.content += guidance
    else last.content.push({ type: 'text', text: guidance })
    return true
  }
}
module.exports = { settle, steady, namedFiles, read, lost, cached, atomic, lookup, inject }
