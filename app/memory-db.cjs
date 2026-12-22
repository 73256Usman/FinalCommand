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
      .prepare('SELECT id FROM memories WHERE scope = ? AND project_id = ? AND lower(key) = lower(?) LIMIT 1')
      .get(cleanScope, String(projectId || ''), cleanKey)
    if (existing) {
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
    if (rows.length) return rows
  } catch {}
  const like = '%' + raw.slice(0, 80) + '%'
  return db
    .prepare(
      `SELECT id, scope, project_id, key, content, tags, updated_at
       FROM memories
       WHERE (key LIKE ? OR content LIKE ? OR tags LIKE ?)
         AND (scope = 'global' OR project_id = '' OR project_id = ?)
       ORDER BY updated_at DESC LIMIT ?`,
    )
    .all(like, like, like, String(projectId || ''), cap)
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

module.exports = { openDb, saveMemory, searchMemories, listMemories, deleteMemory, dbFile }
