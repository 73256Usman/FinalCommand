const path = require('node:path')
const { atomic, read, cached, lookup } = require('./projects.cjs')
const memoryDb = require('./memory-db.cjs')
const filename = (home) => path.join(home, 'storages', 'project-notes.json')
const rules =
  /^remember (for this project|for this chat|across chats|that|my name is|my preferred name is)[,:]?\s+(.+)$/i
// Block actual secrets: key blocks, live tokens and a stated password or key value.
// Git SHAs, UUIDs, paths and technical notes that only mention such words are kept.
const sensitive =
  /-----BEGIN [^-\n]*PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{24,}|github_pat_[A-Za-z0-9_]{24,}|\b(?:sk-[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16})\b|\b(?:passwords?|passwd|passphrase|api[ _-]?key|access[ _-]?token|recovery code|pin (?:number|code))\s*(?:[:=]|is\b)\s*\S/i
const pending = new Map()
function stage(sid, value) {
  if (typeof sid !== 'string' || typeof value !== 'string' || !sid) return
  const t = value.trim()
  if (t.length <= 350 && rules.test(t)) {
    if (pending.size >= 32) pending.delete(pending.keys().next().value)
    pending.set(sid, t)
  } else pending.delete(sid)
}
function state(home, sid) {
  const proj = lookup(home, sid),
    db = cached(filename(home))
  return {
    sid,
    id: proj?.id,
    project: proj?.title,
    local: proj?.note || '',
    shared: db.shared?.text || '',
    pinned: db['chat-' + sid]?.text || '',
    enabled: db.enabled !== false,
    // Learning from what the person writes, and chats that stay private.
    learn: db.learn !== false,
    private: !!db['private-' + sid],
  }
}
function store(home, { sid, id, shared, local, enabled, pinned, learn, private: hidden, forget }) {
  const old = state(home, sid)
  if (id !== old.id) throw Error('The project changed. Open Memory again.')
  if (typeof shared !== 'string' || shared.length > 8000 || typeof local !== 'string' || local.length > 12000)
    throw Error('Shorten the notes (max 8,000 shared / 12,000 project characters) and try again.')
  const db = read(filename(home))
  function write(k, s) {
    if (s.trim()) db[k] = { text: s.trim(), time: new Date().toISOString() }
    else delete db[k]
  }
  if (pinned !== undefined) {
    if (typeof pinned !== 'string' || pinned.length > 8000)
      throw Error('Use up to 8,000 characters in this chat.')
    if (/^[a-zA-Z0-9_.-]{1,144}$/.test(sid || '')) write('chat-' + sid, pinned)
  }
  write('shared', shared)
  if (id && /^[0-9a-z-]{1,80}$/i.test(id)) write(id, local)
  db.enabled = !!enabled
  if (learn !== undefined) db.learn = !!learn
  if (hidden !== undefined && /^[a-zA-Z0-9_.-]{1,144}$/.test(sid || '')) {
    if (hidden) db['private-' + sid] = true
    else delete db['private-' + sid]
  }
  if (Array.isArray(forget)) {
    // Only what the app knows about the person can go from here.
    const mine = new Set(require('./about-me.cjs').list().map((x) => x.id))
    for (const x of forget) if (mine.has(Number(x))) memoryDb.deleteMemory(Number(x))
  }
  atomic(filename(home), db)
}
function before(home, sid, messages) {
  let s = state(home, sid),
    hint = ''
  const draft = pending.get(sid)
  if (draft) {
    const m = messages.findLast(
      (m) =>
        m.role === 'user' &&
        !/^<system-reminder>/i.test(typeof m.content === 'string' ? m.content : m.content?.[0]?.text || ''),
    )
    const input =
      typeof m?.content === 'string'
        ? m.content
        : m?.content
            ?.filter((p) => p.type === 'text')
            .map((p) => p.text)
            .join('\n')
    const match = draft.match(rules)
    if (match && input?.trim() === draft && messages.at(-1)?.role === 'user') {
      pending.delete(sid)
      const target =
        match[1].toLowerCase() === 'for this project'
          ? 'local'
          : match[1].toLowerCase() === 'for this chat'
            ? 'pinned'
            : 'shared'
      const fact =
        (/^my /i.test(match[1]) ? match[1] + ' ' : '') +
        match[2]
          .trim()
          .replace(
            /([.!?])\s+(?:please )?(?:reply|respond|answer) (?:with|only|just|in) [^.!?]{1,95}[.!?]?$/i,
            '$1',
          )
      if (!s.enabled) hint = 'Memory is turned off.'
      else if (sensitive.test(fact)) hint = 'Sensitive text, such as a password or key, was not saved to memory.'
      else if (target === 'local' && !s.id) hint = 'Open a project to save a project note.'
      else {
        let lines = s[target].split('\n').filter(Boolean)
        if (/^my (?:preferred )?name is /i.test(fact))
          lines = lines.filter((line) => !/^my (?:preferred )?name is /i.test(line))
        if (!lines.includes(fact)) lines.push(fact)
        s[target] = lines.join('\n')
        try {
          store(home, s)
          try {
            memoryDb.saveMemory({
              scope: target === 'local' ? 'project' : target === 'pinned' ? 'chat' : 'global',
              projectId: s.id || '',
              sessionId: sid || '',
              content: fact,
            })
          } catch {}
          hint =
            target === 'local'
              ? 'Saved for this project.'
              : target === 'pinned'
                ? 'Pinned to this chat.'
                : 'Saved across chats.'
        } catch (err) {
          hint = err?.message || 'Could not save. Check Settings → Memory.'
          s = state(home, sid)
        }
      }
    }
  }
  return { shared: s.enabled ? s.shared : '', pinned: s.enabled ? s.pinned : '', enabled: s.enabled, private: s.private, learn: s.enabled && s.learn && !s.private && !draft, hint }
}
// A deleted chat takes along what was written down for it alone. Notes for all chats and for a project stay, and so
// does what the person told about themselves: that is theirs, and Settings shows and removes it.
function forget(home, ids) {
  const db = read(filename(home)), mine = ids.flatMap((id) => ['chat-' + id, 'private-' + id]).filter((k) => k in db)
  for (const k of mine) delete db[k]
  if (mine.length) atomic(filename(home), db)
  for (const id of ids) pending.delete(id)
  memoryDb.forgetChats(ids)
}
module.exports = { before, stage, store, state, forget }
