'use strict'
// Portable SQLite + FTS5 persistent memory store under <FinalCommand>/data/memory.db.
// Uses Node 24's built-in node:sqlite (zero external server, 100% single-folder portable).
const fs = require('node:fs'),
  path = require('node:path')
const { DatabaseSync } = require('node:sqlite')

const root = path.resolve(__dirname, '..')
let dbInstance = null
let dbPathCurrent = ''

function dbFile(customPath) {
  return customPath || path.join(process.env.FINALCOMMAND_STATE || path.join(root, 'data'), 'memory.db')
}

function openDb(customPath) {
  const file = dbFile(customPath)
  if (dbInstance && dbPathCurrent === file) return dbInstance
  if (dbInstance) {
    try { dbInstance.close() } catch {}
    dbInstance = null
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  let db
  try {
    db = ready(file)
  } catch (e) {
    // 11 is damaged, 26 is no database. A file that is only locked stays where it is.
    if (e.errcode !== 11 && e.errcode !== 26) throw e
    // The two helper files go first: left beside a new file, they would bring the damage back.
    for (const end of ['-wal', '-shm', '']) if (fs.existsSync(file + end)) fs.renameSync(file + end, file + '.damaged' + end)
    db = ready(file)
    // Often only the search index is damaged, and every fact can still be read.
    try {
      db.prepare('ATTACH ? AS old').run(file + '.damaged')
      // Its version says whether its second copies are gone already.
      db.exec('PRAGMA user_version = ' + db.prepare('PRAGMA old.user_version').get().user_version)
      for (const t of ['memories', 'memory_history', 'memory_heard']) db.exec(`INSERT INTO ${t} SELECT * FROM old.${t}`)
    } catch {
      if (!db.prepare('SELECT 1 FROM memories').get()) require('./projects.cjs').lost.push('What FinalCommand had learned about you was damaged and starts new. The old file is still there as memory.db.damaged.')
    }
    try { db.exec('DETACH old') } catch {}
  }
  dbInstance = db
  dbPathCurrent = file
  // Earlier versions kept a second copy of each note here, which the Memory window could neither show nor remove.
  // What the model saved carries its folder, and what the app learned carries a key.
  if (!db.prepare('PRAGMA user_version').get().user_version)
    db.exec(`DELETE FROM memories WHERE key = '' AND tags = '' AND project_id NOT LIKE '%:%' AND project_id NOT LIKE '\\\\%'; PRAGMA user_version = 1`)
  return db
}
function ready(file) {
  const db = new DatabaseSync(file)
  try {
    db.exec(TABLES)
    // Damage in the middle only shows when everything is read. The search index counts too: saving and the backup need it.
    const { quick_check: state } = db.prepare('PRAGMA quick_check(1)').get()
    if (state !== 'ok') throw Object.assign(Error(state), { errcode: 11 })
  } catch (e) {
    db.close()
    throw e
  }
  return db
}
const TABLES = `
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS memories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      scope TEXT NOT NULL DEFAULT 'project',
      project_id TEXT NOT NULL DEFAULT '',
      session_id TEXT NOT NULL DEFAULT '',
      key TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      tags TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS memory_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      memory_id INTEGER NOT NULL,
      content TEXT NOT NULL,
      valid_from TEXT NOT NULL,
      replaced_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS memory_heard (key TEXT NOT NULL, session_id TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (key, session_id));
    CREATE INDEX IF NOT EXISTS memory_history_of ON memory_history(memory_id, id);
    CREATE TRIGGER IF NOT EXISTS memory_history_gone AFTER DELETE ON memories BEGIN
      DELETE FROM memory_history WHERE memory_id = old.id;
    END;
    CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
      key, content, tags,
      content='memories',
      content_rowid='id',
      tokenize='unicode61'
    );
    CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
      INSERT INTO memories_fts(rowid, key, content, tags) VALUES (new.id, new.key, new.content, new.tags);
    END;
    CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
      INSERT INTO memories_fts(memories_fts, rowid, key, content, tags) VALUES ('delete', old.id, old.key, old.content, old.tags);
    END;
    CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE ON memories BEGIN
      INSERT INTO memories_fts(memories_fts, rowid, key, content, tags) VALUES ('delete', old.id, old.key, old.content, old.tags);
      INSERT INTO memories_fts(rowid, key, content, tags) VALUES (new.id, new.key, new.content, new.tags);
    END;
`

function saveMemory({ scope = 'project', projectId = '', sessionId = '', key = '', content = '', tags = '' } = {}, customPath) {
  const text = String(content || '').trim()
  if (!text) throw new Error('Memory content cannot be empty.')
  if (text.length > 12000) throw new Error('Memory content exceeds 12,000 characters.')
  const db = openDb(customPath)
  const now = new Date().toISOString()
  const cleanScope = ['global', 'project', 'chat'].includes(scope) ? scope : 'project'
  const cleanKey = String(key || '').trim().slice(0, 160)
  const cleanTags = Array.isArray(tags) ? tags.join(', ') : String(tags || '').trim().slice(0, 240)
  if (cleanKey) {
    const existing = db
      .prepare("SELECT id, content, updated_at FROM memories WHERE scope = ? AND project_id = ? AND lower(key) = lower(?) AND (scope <> 'chat' OR session_id = ?) LIMIT 1")
      .get(cleanScope, String(projectId || ''), cleanKey, String(sessionId || ''))
    if (existing) {
      // A replaced fact is kept with its dates, so the change can be explained. The newest ten are enough.
      if (existing.content !== text) {
        db.prepare('INSERT INTO memory_history(memory_id, content, valid_from, replaced_at) VALUES (?, ?, ?, ?)')
          .run(existing.id, existing.content, existing.updated_at, now)
        db.prepare('DELETE FROM memory_history WHERE memory_id = ? AND id NOT IN (SELECT id FROM memory_history WHERE memory_id = ? ORDER BY id DESC LIMIT 10)')
          .run(existing.id, existing.id)
      }
      db.prepare('UPDATE memories SET content = ?, tags = ?, session_id = ?, updated_at = ? WHERE id = ?')
        .run(text, cleanTags, String(sessionId || ''), now, existing.id)
      return { id: existing.id, updated: true, scope: cleanScope, key: cleanKey }
    }
  }
  const info = db
    .prepare('INSERT INTO memories(scope, project_id, session_id, key, content, tags, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(cleanScope, String(projectId || ''), String(sessionId || ''), cleanKey, text, cleanTags, now, now)
  return { id: Number(info.lastInsertRowid), updated: false, scope: cleanScope, key: cleanKey }
}

// In how many different chats was this wish heard? Older than half a year no longer counts.
function heard(key, session, customPath) {
  const db = openDb(customPath)
  db.prepare('DELETE FROM memory_heard WHERE at < ?').run(new Date(Date.now() - 182 * 86400000).toISOString())
  db.prepare('INSERT OR REPLACE INTO memory_heard(key, session_id, at) VALUES (?, ?, ?)').run(key, String(session || ''), new Date().toISOString())
  return db.prepare('SELECT count(*) n FROM memory_heard WHERE key = ?').get(key).n
}
// Take back a change: the earlier text is true again.
function restore(id, content, customPath) {
  const db = openDb(customPath)
  db.prepare('UPDATE memories SET content = ?, updated_at = ? WHERE id = ?').run(content, new Date().toISOString(), Number(id))
  db.prepare('DELETE FROM memory_history WHERE id = (SELECT max(id) FROM memory_history WHERE memory_id = ? AND content = ?)').run(Number(id), content)
}
// Say what a fact replaced, clearly marked as no longer true.
function dated(db, rows) {
  const past = db.prepare('SELECT content, valid_from, replaced_at FROM memory_history WHERE memory_id = ? ORDER BY id DESC LIMIT 3')
  return rows.map((r) => {
    const old = past.all(r.id)
    return old.length
      ? { ...r, no_longer_true: old.map((o) => ({ content: o.content.slice(0, 300), from: o.valid_from.slice(0, 10), replaced_on: o.replaced_at.slice(0, 10) })) }
      : r
  })
}
// A note for one chat is found in that chat only.
function searchMemories(query, { projectId = '', sessionId = '', limit = 10 } = {}, customPath) {
  const db = openDb(customPath)
  const cap = Math.max(1, Math.min(50, Number(limit) || 10))
  const raw = String(query || '').trim()
  if (!raw) return listMemories({ projectId, sessionId, limit: cap }, customPath)
  const tokens = raw
    .replace(/[^\p{L}\p{N}_.-]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .slice(0, 8)
  if (!tokens.length) return listMemories({ projectId, sessionId, limit: cap }, customPath)
  const matchExpr = tokens.map((t) => '"' + t.replaceAll('"', '') + '"*').join(' OR ')
  try {
    const rows = db
      .prepare(
        `SELECT m.id, m.scope, m.project_id, m.key, m.content, m.tags, m.updated_at, bm25(memories_fts) AS rank
         FROM memories_fts
         JOIN memories m ON m.id = memories_fts.rowid
         WHERE memories_fts MATCH ?
           AND (m.scope = 'global' OR m.project_id = '' OR m.project_id = ?)
           AND (m.scope <> 'chat' OR m.session_id = ?)
         ORDER BY rank, m.updated_at DESC
         LIMIT ?`,
      )
      .all(matchExpr, String(projectId || ''), String(sessionId || ''), cap)
    if (rows.length) return dated(db, rows)
  } catch {}
  const like = '%' + raw.slice(0, 80) + '%'
  return dated(db, db
    .prepare(
      `SELECT id, scope, project_id, key, content, tags, updated_at
       FROM memories
       WHERE (key LIKE ? OR content LIKE ? OR tags LIKE ?)
         AND (scope = 'global' OR project_id = '' OR project_id = ?)
         AND (scope <> 'chat' OR session_id = ?)
       ORDER BY updated_at DESC LIMIT ?`,
    )
    .all(like, like, like, String(projectId || ''), String(sessionId || ''), cap))
}

function listMemories({ projectId = '', sessionId = '', scope = '', limit = 20 } = {}, customPath) {
  const db = openDb(customPath)
  const cap = Math.max(1, Math.min(100, Number(limit) || 20))
  if (scope) {
    return db
      .prepare(
        `SELECT id, scope, project_id, key, content, tags, updated_at
         FROM memories
         WHERE scope = ? AND (project_id = '' OR project_id = ?) AND (scope <> 'chat' OR session_id = ?)
         ORDER BY updated_at DESC LIMIT ?`,
      )
      .all(scope, String(projectId || ''), String(sessionId || ''), cap)
  }
  return db
    .prepare(
      `SELECT id, scope, project_id, key, content, tags, updated_at
       FROM memories
       WHERE (scope = 'global' OR project_id = '' OR project_id = ?) AND (scope <> 'chat' OR session_id = ?)
       ORDER BY updated_at DESC LIMIT ?`,
    )
    .all(String(projectId || ''), String(sessionId || ''), cap)
}

function deleteMemory(id, customPath) {
  const db = openDb(customPath)
  const info = db.prepare('DELETE FROM memories WHERE id = ?').run(Number(id))
  return { deleted: info.changes > 0 }
}

// What was pinned to these chats alone, and the wishes heard in them. Everything is written anew, so the text does not stay in unused places of the file.
function forgetChats(ids, customPath) {
  if (!ids.length || !fs.existsSync(dbFile(customPath))) return
  const db = openDb(customPath), gone = ["memories WHERE scope = 'chat' AND", 'memory_heard WHERE'].map((t) => db.prepare(`DELETE FROM ${t} session_id = ?`))
  if (ids.flatMap((id) => gone.map((g) => g.run(id).changes)).some(Boolean)) db.exec("INSERT INTO memories_fts(memories_fts) VALUES ('rebuild'); VACUUM; PRAGMA wal_checkpoint(TRUNCATE)")
}

module.exports = { forgetChats, heard, restore, openDb, saveMemory, searchMemories, listMemories, deleteMemory, dbFile }
