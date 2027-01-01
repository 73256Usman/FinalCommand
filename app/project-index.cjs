'use strict'
// This CLI runs in the bundled Node runtime. No shell or project code is loaded.
const fs = require('node:fs'),
  path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { SECRET } = require('./harmless.cjs')
const maxFiles = 1800,
  maxBytes = 90 * 1024 ** 2,
  maxChunks = 40000
const supported =
  /\.(?:txt|log|csv|tsv|md|rst|toml|ini|cfg|conf|yml|yaml|jsonl?|xml|html?|css|[cm]?[jt]sx?|pyi?|ps1|psm1|rb|php|sh|bash|go|rs|java|kt|cs|cpp|hpp|cc|h|c|swift|sql|pdf|docx)$/i
const avoid =
  /^\.|^(?:vendor|out|node_modules|target|build|venv|dist|__pycache__|coverage|cache|obj|bin|backups|runtime|models|AppData|Windows|Program Files(?: \(x86\))?|System Volume Information)$|\.min\.[^.]+$|lock\.json$|^(?:secrets?|credentials?|passwords?|private[_-]?keys?)\.(?:txt|log|csv|tsv|md|toml|ini|cfg|conf|ya?ml|json|xml|pdf|docx)$/i
function eligible(rel) {
  return supported.test(rel) && !rel.split(/[\\/]/).some((s) => avoid.test(s) || /[\x00-\x1f]/.test(s))
}
function redact(s) {
  return s
    .replace(/-----BEGIN [^-\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-\n]*PRIVATE KEY-----|$)/gi, (s) =>
      s
        .split('\n')
        .map(() => '[private key omitted]')
        .join('\n'),
    )
    .replace(
      /^.*(?:\b(?:api[_-]?key|authorization|password|passwd|secret|access[_-]?token|private[_-]?key|client[_-]?secret)\b["']?\s*[:=]|\bbearer\s+\S{7}|gh[pousr]_[A-Za-z0-9]{16}|sk-[A-Za-z0-9_]{18}).*$/gim,
      '[sensitive line omitted]',
    )
}
function clean(s) {
  return s
    .replace(
      /<\|[^>\n]{1,90}\|>|<\/?(?:tool_call|function|parameter|system-reminder)\b[^>]*>/gi,
      '[marker omitted]',
    )
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')
}
function mapFile(file, lines, source) {
  const ext = path.extname(file)
  if (
    !/^\.(?:[cm]?[jt]sx?|pyi?|ps1|psm1|rb|php|sh|bash|go|rs|java|kt|cs|cpp|hpp|cc|h|c|swift|sql)$/i.test(ext)
  )
    return []
  const found = new Map()
  const add = (n, label) => {
    if (found.size < 180 && n > 0 && label && !/omitted\]/.test(label))
      found.set(n, clean(label.trim().slice(0, 124)))
  }
  if (/^\.[cm]?js$/i.test(ext) && source.length < 370000) {
    try {
      const acorn = require('../runtime/harness/node_modules/acorn')
      const tree = acorn.parse(source, {
        ecmaVersion: 'latest',
        sourceType: ext.toLowerCase() === '.cjs' ? 'script' : 'module',
        locations: true,
        allowHashBang: true,
      })
      for (const node of tree.body) {
        const d = node.declaration || node
        const types = ['FunctionDeclaration', 'ClassDeclaration', 'ImportDeclaration', 'ExportAllDeclaration']
        if (
          types.includes(d.type) ||
          (d.type === 'VariableDeclaration' &&
            d.declarations.some(
              (v) => /Function|Class/.test(v.init?.type) || v.init?.callee?.name === 'require',
            ))
        )
          add(node.loc.start.line, lines[node.loc.start.line - 1]?.split('{')[0] || '')
        if (d.type === 'ClassDeclaration')
          for (const prop of d.body.body)
            if (prop.type === 'MethodDefinition')
              add(prop.loc.start.line, lines[prop.loc.start.line - 1]?.split('{')[0])
      }
    } catch {}
  }
  let comment = false
  for (let i = 0; i < lines.length && found.size < 180; i++) {
    const row = lines[i].trim().slice(0, 340)
    if (comment) {
      if (row.includes('*/')) comment = false
      continue
    }
    if (row.startsWith('/*')) {
      comment = !row.includes('*/')
      continue
    }
    if (!row || /^(?:#(?!include)|\/\/|--|\*)/.test(row)) continue
    const declaration =
      /^(?:(?:export|default|abstract|public|pub|private|protected|async|static|internal|declare|final|override)\s+)*(?:(?:function|def|class|struct|fn|func|enum|trait|interface|type|namespace|module|import|from|use|package|#include|sub)\s+|(?:const|let|var)\s+[\w$-]+\s*=\s*(?:async|function|require|\([^)]*\)\s*=>|[\w$]+\s*=>)|(?:[A-Za-z_]\w*[?*&:\[\]<>]*)\s+[\w$]+\s*\([^;]*\)\s*(?:\{|$)|create\s+(?:table|view|procedure)\b)/i.test(
        row,
      )
    if (declaration && !/^(?:if|for|while|return|throw|else)\b/.test(row))
      add(
        i + 1,
        /^(?:import|from|use|\#include)\b/.test(row)
          ? row
          : row.replace(/\s*\{.*$/, '').replace(/\s*=>.*$/, ' =>'),
      )
  }
  return [...found].sort((a, b) => a[0] - b[0])
}
function textChunks(s, page, code, limit) {
  const src = clean(redact(s.replace(/\r\n?/g, '\n')))
  const lines = src.replace(/\n$/, '').split('\n'),
    parts = []
  if (
    code &&
    /\.(?:[cm]?[jt]sx?|pyi?|ps1|psm1|rb|php|sh|bash|go|rs|java|kt|cs|cpp|hpp|cc|h|c|swift|sql)$/i.test(code)
  ) {
    const defs = mapFile(code, lines, src)
    if (defs.length === 0)
      parts.push({ kind: 'map', a: 1, b: 1, body: 'Source file · no declarations detected' })
    for (let j = 0; j < defs.length; j += 9) {
      const group = defs.slice(j, j + 9)
      parts.push({
        kind: 'map',
        a: group[0][0],
        b: group.at(-1)[0],
        body: group.map(([line, d]) => 'L' + line + '  ' + d).join('\n'),
      })
    }
  }
  for (let i = 0; i < lines.length && parts.length < limit;) {
    const line = lines[i],
      first = i + 1
    let text = line
    i++
    if (text.length <= 940) {
      while (i < lines.length && i - first < 10 && text.length + lines[i].length < 940)
        text += '\n' + lines[i++]
    }
    for (let k = 0; k < text.length && parts.length < limit; k += 920) {
      const body = text.slice(k, k + 940).trim()
      if (body) parts.push({ kind: page ? 'pdf' : 'text', a: page || first, b: page || i, body })
    }
  }
  return parts
}
async function extract(file, buf, limit) {
  if (/\.docx$/i.test(file)) {
    const text = await require('./word-reader.cjs').read(buf)
    return {
      parts: textChunks(text, 0, null, limit).map((r) => ({ ...r, kind: 'docx' })),
      excluded: text ? 0 : 1,
    }
  }
  if (!/\.pdf$/i.test(file)) {
    if (buf.subarray(0, 4000).includes(0)) return { parts: [], excluded: 1 }
    return { parts: textChunks(new TextDecoder('utf-8', { fatal: true }).decode(buf), 0, file, limit) }
  }
  if (!Uint8Array.prototype.toHex)
    Object.defineProperty(Uint8Array.prototype, 'toHex', {
      value: function () {
        return Buffer.from(this).toString('hex')
      },
    })
  const pdf = await import('./vendor/pdf.min.mjs')
  pdf.GlobalWorkerOptions.workerSrc = require('node:url').pathToFileURL(
    path.join(__dirname, 'vendor/pdf.worker.min.mjs'),
  ).href
  const task = pdf.getDocument({
    data: new Uint8Array(buf),
    disableFontFace: true,
    useSystemFonts: false,
    isEvalSupported: false,
    useWasm: false,
    verbosity: 0,
  })
  const parts = []
  let skipped = 0
  try {
    const doc = await task.promise
    for (let n = 1; n <= doc.numPages; n++) {
      if (n > 150 || parts.length >= limit) {
        skipped += doc.numPages - n + 1
        break
      }
      const page = await doc.getPage(n)
      const text = (await page.getTextContent()).items
        .map((i) => (i.str || '') + (i.hasEOL ? '\n' : ' '))
        .join('')
        .trim()
      if (!text) skipped++
      else parts.push(...textChunks(text, n, null, limit - parts.length))
      page.cleanup()
    }
    return { parts, skipped }
  } finally {
    await task.destroy()
  }
}
const timekey = (s) => [s.ino, s.size, s.mtimeNs, s.ctimeNs].join('/')
function discover(root, stats, rules) {
  const results = new Map(),
    queue = ['']
  let bytes = 0,
    entries = 0
  while (queue.length) {
    const dir = queue.shift()
    const dirpath = path.join(root, dir)
    if (dir && fs.realpathSync.native(dirpath) !== dirpath) continue
    const list = fs.readdirSync(dirpath, { withFileTypes: true })
    for (const entry of list) {
      if (++entries > 24000 || results.size >= maxFiles) {
        stats.limited = true
        return results
      }
      const name = entry.name
      if (avoid.test(name) || entry.isSymbolicLink() || /[\x00-\x1f]/.test(name)) continue
      const rel = dir ? dir + '/' + name : name
      if (rules.excludes(rel, entry.isDirectory())) {
        stats.excluded++
        continue
      }
      if (entry.isDirectory()) {
        if (rel.split('/').length < 12) queue.push(rel)
        else stats.limited = true
      }
      // What the read tool asks for is not copied into the index either. Not in eligible(): that also judges the parts of a GitHub address.
      if (!entry.isFile() || !eligible(rel) || SECRET.test(rel)) continue
      const full = path.join(root, rel)
      try {
        const s = fs.lstatSync(full, { bigint: true })
        if (
          !s.isFile() ||
          s.nlink > 1n ||
          Number(s.size) > (/\.(?:pdf|docx)$/i.test(name) ? 24 : 2) * 1024 ** 2 ||
          fs.realpathSync.native(full) !== full
        ) {
          stats.skipped++
          continue
        }
        if (bytes + Number(s.size) > maxBytes) {
          stats.limited = true
          continue
        }
        bytes += Number(s.size)
        results.set(rel, { full, stamp: timekey(s) })
      } catch {
        stats.skipped++
      }
    }
  }
  return results
}
const terms = (q) =>
  [
    ...new Set(
      (q.match(/[\p{L}\p{N}_]{2,60}/gu) || [])
        .map((x) => x.toLowerCase())
        .filter(
          (x) =>
            !/^(?:please|the|this|that|and|from|what|does|return|how|find|about|source|tool|file|read|using|use|give|show|our|your|for|are|can|you|have|only|with|which|where|project|who|when|was|tell|into|its|why|then|answer|current|code|just|according|name|write|change|update|list|now|open|files|all|page|would|these|not|use|there|work|could|explain|help|each|should|verify|any|look|check|include|again|compare|both|line|lines|text|data|how|has|each|here|will|also|is|it|of|in|to|me|do|on|or|as|at|be|by|my|an|we|if)$/i.test(
              x,
            ),
        ),
    ),
  ].slice(0, 12)
function cite(r) {
  return (
    r.file +
    (r.kind === 'pdf'
      ? ' · p. ' + r.a
      : (r.kind === 'docx' ? ' · ¶' : ' · L') + r.a + (r.a === r.b ? '' : '–' + r.b))
  )
}
async function search({ dir, file, mode = 'search', query = '', offset = 0 }) {
  const root = fs.realpathSync.native(dir)
  const stats = { changed: 0, skipped: 0, pages: 0, limited: false }
  if (path.parse(root).root === root || !fs.statSync(root).isDirectory() || root.startsWith('\\\\'))
    throw Error('Choose a local project folder, not a whole drive.')
  const rules = require('./search-exclusions.cjs').read(root)
  stats.excluded = 0
  const files = discover(root, stats, rules)
  const db = new DatabaseSync(file, {
    enableDoubleQuotedStringLiterals: false,
    allowExtension: false,
    timeout: 2500,
  })
  try {
    db.exec(
      "PRAGMA trusted_schema=OFF; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA temp_store=MEMORY; CREATE TABLE IF NOT EXISTS files(path TEXT PRIMARY KEY,stamp TEXT,n INTEGER,skipped INTEGER,pages INTEGER); CREATE VIRTUAL TABLE IF NOT EXISTS chunks USING fts5(file,kind UNINDEXED,a UNINDEXED,b UNINDEXED,body,tokenize='unicode61 remove_diacritics 2');",
    )
    const del = db.prepare('DELETE FROM chunks WHERE file=?'),
      remove = db.prepare('DELETE FROM files WHERE path=?'),
      ins = db.prepare('INSERT INTO chunks(file,kind,a,b,body) VALUES(?,?,?,?,?)')
    db.exec('BEGIN IMMEDIATE')
    let count = 0
    const keep = new Set()
    for (const old of db.prepare('SELECT * FROM files').all()) {
      if (files.get(old.path)?.stamp === old.stamp && old.n < 800) {
        keep.add(old.path)
        count += old.n
        stats.pages += old.pages
        stats.skipped += old.skipped
      } else {
        del.run(old.path)
        remove.run(old.path)
        stats.changed++
      }
    }
    for (const [rel, item] of files) {
      if (keep.has(rel)) continue
      if (count >= maxChunks) {
        stats.limited = true
        break
      }
      const limit = Math.min(800, maxChunks - count)
      let out
      try {
        const buf = fs.readFileSync(item.full)
        out = await extract(rel, buf, limit)
        if (timekey(fs.lstatSync(item.full, { bigint: true })) !== item.stamp) throw Error('Updated')
      } catch {
        stats.skipped++
        continue
      }
      if (out.parts.length >= limit) stats.limited = true
      for (const r of out.parts.slice(0, limit)) ins.run(rel, r.kind, r.a, r.b, r.body)
      const used = Math.min(out.parts.length, limit)
      stats.changed++
      count += used
      stats.skipped += out.excluded || 0
      stats.pages += out.skipped || 0
      db.prepare('INSERT INTO files VALUES(?,?,?,?,?)').run(
        rel,
        item.stamp,
        used,
        out.excluded || 0,
        out.skipped || 0,
      )
    }
    rules.validate()
    db.exec('COMMIT')
    stats.count = db.prepare('SELECT COUNT(*) AS n FROM files WHERE n>0').get().n
    stats.mapped = db.prepare("SELECT COUNT(DISTINCT file) AS n FROM chunks WHERE kind='map'").get().n
    const map = mode === 'map',
      automatic = mode === 'auto'
    let tokens = terms(query)
    if (!tokens.length && !automatic && query.trim())
      tokens = (query.match(/[\p{L}\p{N}_]{1,60}/gu) || []).slice(0, 8)
    let rows = []
    if (tokens.length) {
      const expr = tokens.map((x) => '"' + x + '"*').join(' OR ')
      rows = db
        .prepare(
          'SELECT file,kind,a,b,body FROM chunks WHERE chunks MATCH ? ' +
            (map ? "AND kind='map' " : automatic ? '' : "AND kind!='map' ") +
            'ORDER BY rank LIMIT ? OFFSET ?',
        )
        .all(expr, automatic ? 9 : 21, offset)
    } else if (map && !query.trim())
      rows = db
        .prepare(
          "SELECT file,kind,a,b,body FROM chunks WHERE kind='map' ORDER BY file COLLATE NOCASE,a LIMIT 21 OFFSET ?",
        )
        .all(offset)
    if (mode === 'meaning' && query.trim()) {
      try {
        rows = await require('./desk-tools.cjs').hybrid(db, query, rows, stats)
      } catch {
        stats.unavailable = true
        rows = rows.slice(0, 20)
      }
    }
    const seen = new Set(),
      items = []
    for (const r of rows.slice(0, 20)) {
      if (!files.has(r.file) || rules.excludes(r.file, false)) continue
      if (automatic && seen.has(r.file)) continue
      if (/[<>]/.test(r.file)) continue
      seen.add(r.file)
      items.push({ cite: cite(r), body: r.body, kind: r.kind })
      if (automatic && items.length >= 3) break
    }
    rules.validate()
    return { stats, items, more: rows.length > 20 }
  } finally {
    db.close()
  }
}
if (require.main === module) {
  console.log = console.warn = () => {}
  search(JSON.parse(fs.readFileSync(0, 'utf8')))
    .then((result) => process.stdout.write(JSON.stringify(result)))
    .catch((e) => {
      process.stderr.write(String(e.message).slice(0, 500))
      process.exitCode = 1
    })
}
module.exports = { search, eligible, terms, textChunks }
