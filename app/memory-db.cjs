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
  const db = new DatabaseSync(file)
  db.exec(`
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
  `)
  dbInstance = db
  dbPathCurrent = file
  return db
}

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
      .prepare('SELECT id, content, updated_at FROM memories WHERE scope = ? AND project_id = ? AND lower(key) = lower(?) LIMIT 1')
      .get(cleanScope, String(projectId || ''), cleanKey)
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
function searchMemories(query, { projectId = '', limit = 10 } = {}, customPath) {
  const db = openDb(customPath)
  const cap = Math.max(1, Math.min(50, Number(limit) || 10))
  const raw = String(query || '').trim()
  if (!raw) return listMemories({ projectId, limit: cap }, customPath)
  const tokens = raw
    .replace(/[^\p{L}\p{N}_.-]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .slice(0, 8)
  if (!tokens.length) return listMemories({ projectId, limit: cap }, customPath)
  const matchExpr = tokens.map((t) => '"' + t.replaceAll('"', '') + '"*').join(' OR ')
  try {
    const rows = db
      .prepare(
        `SELECT m.id, m.scope, m.project_id, m.key, m.content, m.tags, m.updated_at, bm25(memories_fts) AS rank
         FROM memories_fts
         JOIN memories m ON m.id = memories_fts.rowid
         WHERE memories_fts MATCH ?
           AND (m.scope = 'global' OR m.project_id = '' OR m.project_id = ?)
         ORDER BY rank, m.updated_at DESC
         LIMIT ?`,
      )
      .all(matchExpr, String(projectId || ''), cap)
    if (rows.length) return dated(db, rows)
  } catch {}
  const like = '%' + raw.slice(0, 80) + '%'
  return dated(db, db
    .prepare(
      `SELECT id, scope, project_id, key, content, tags, updated_at
       FROM memories
       WHERE (key LIKE ? OR content LIKE ? OR tags LIKE ?)
         AND (scope = 'global' OR project_id = '' OR project_id = ?)
       ORDER BY updated_at DESC LIMIT ?`,
    )
    .all(like, like, like, String(projectId || ''), cap))
}

function listMemories({ projectId = '', scope = '', limit = 20 } = {}, customPath) {
  const db = openDb(customPath)
  const cap = Math.max(1, Math.min(100, Number(limit) || 20))
  if (scope) {
    return db
      .prepare(
        `SELECT id, scope, project_id, key, content, tags, updated_at
         FROM memories
         WHERE scope = ? AND (project_id = '' OR project_id = ?)
         ORDER BY updated_at DESC LIMIT ?`,
      )
      .all(scope, String(projectId || ''), cap)
  }
  return db
    .prepare(
      `SELECT id, scope, project_id, key, content, tags, updated_at
       FROM memories
       WHERE scope = 'global' OR project_id = '' OR project_id = ?
       ORDER BY updated_at DESC LIMIT ?`,
    )
    .all(String(projectId || ''), cap)
}

function deleteMemory(id, customPath) {
  const db = openDb(customPath)
  const info = db.prepare('DELETE FROM memories WHERE id = ?').run(Number(id))
  return { deleted: info.changes > 0 }
}

// What was pinned to these chats alone. The words also leave the search index and the part of the file that waits to be written in.
function forgetChats(ids, customPath) {
  if (!ids.length || !fs.existsSync(dbFile(customPath))) return
  const db = openDb(customPath)
  let gone = 0
  for (const id of ids) gone += db.prepare("DELETE FROM memories WHERE session_id = ? AND scope = 'chat'").run(id).changes + db.prepare('DELETE FROM memory_heard WHERE session_id = ?').run(id).changes
  if (gone) db.exec("INSERT INTO memories_fts(memories_fts) VALUES('optimize'); PRAGMA wal_checkpoint(TRUNCATE);")
}

module.exports = { heard, restore, openDb, saveMemory, searchMemories, listMemories, deleteMemory, forgetChats, dbFile }
