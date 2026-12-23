'use strict'
// Local and opt-in. Check the actual installation without launching secondary
// services, connecting accounts, walking user projects, or loading another model.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const hash = require('node:crypto')
const base = path.resolve(__dirname, '..')
const helpers = [
  [
    'Desktop',
    'FinalCommand.exe',
    'runtime/desktop/FinalCommand.Desktop.exe',
    'app/mark.ico',
    'app/search-exclusions.cjs',
    'runtime/desktop/resources/app/index.js',
    'app/host.cjs',
    'app/bar.js',
    'app/workspace-preload.cjs',
  ],
  [
    'Work and Chat',
    'runtime/harness/node.exe',
    'app/provider.cjs',
    'app/tool-gate.cjs',
    'app/task-guard.cjs',
    'app/structured-write.cjs',
    'app/record-view.cjs',
    'app/work-connectors.cjs',
  ],
  [
    'Local inference',
    'runtime/cpu/llama-server.exe',
    'runtime/vulkan/llama-server.exe',
    // Only PCs with an NVIDIA card get this one.
    ...(fs.existsSync(path.join(base, 'runtime', 'cuda')) ? ['runtime/cuda/llama-server.exe'] : []),
  ],
  [
    'Git and GitHub',
    'runtime/git/cmd/git.exe',
    'runtime/github/bin/gh.exe',
    'runtime/integrations/bin/github/github-mcp-server.exe',
  ],
  [
    'Browser and documentation',
    'runtime/integrations/browsers/chromium-1259/chrome-win64/chrome.exe',
    'runtime/integrations/js/node_modules/@playwright/mcp/cli.js',
    'runtime/integrations/js/node_modules/chrome-devtools-mcp/out/Default/gen/src/bin/chrome-devtools-mcp.js',
    'runtime/integrations/js/node_modules/@upstash/context7-mcp/dist/index.js',
  ],
  [
    'Code review',
    'runtime/integrations/bin/osv-scanner.exe',
    'runtime/integrations/symbols/python.exe',
    'runtime/integrations/symbols/Lib/site-packages/serena/mcp.py',
    'runtime/integrations/py/Lib/site-packages/bandit/__init__.py',
  ],
  [
    'Local research',
    'runtime/python/fc_records.py',
    'runtime/python/fc_lab.py',
    'runtime/research/_duckdb.pyd',
    'runtime/research/jq.cp313-win_amd64.pyd',
    'runtime/research/dpkt/__init__.py',
    'app/research.cjs',
    'app/casebook.cjs',
  ],
  [
    'Calculations and sources',
    'runtime/python/fc_science.py',
    'runtime/python/fc_archive.py',
    'runtime/science/scipy/__init__.py',
    'runtime/science/pint/__init__.py',
    'runtime/science/trafilatura/__init__.py',
    'app/quantitative.cjs',
    'app/web-archive.cjs',
  ],
  [
    'Documents and OCR',
    'runtime/integrations/py/python.exe',
    'runtime/integrations/py/Lib/site-packages/markitdown/__init__.py',
    'runtime/integrations/py/Lib/site-packages/tesserocr/tesserocr.cp313-win_amd64.pyd',
    'runtime/integrations/tessdata/eng.traineddata',
    'app/pro-files.py',
  ],
]
function weights(root) {
  const list = path.join(root, 'models', 'manifest.json')
  // A fresh installation has no model yet. That is not a fault.
  if (!fs.existsSync(list)) return []
  const rows = JSON.parse(fs.readFileSync(list, 'utf8'))
  if (!Array.isArray(rows) || rows.length > 64) throw Error('Invalid model list')
  const seen = new Set()
  const lib = require('./model-library.cjs').library(root)
  const pictures = require('./vision.cjs').pairs(path.join(root, 'models')), used = new Set()
  const items = [
    ...rows,
    // The part of a model that reads pictures. Two models can share one.
    ...rows.map((m) => pictures[m.id]).filter((p) => p && !used.has(p.name) && used.add(p.name)),
    ...(rows.some((m) => require('./model-library.cjs').profile(m) && !pictures[m.id])
      ? [require('./vision.cjs').projector]
      : []),
  ]
  return items.map((m) => {
    if (
      !m ||
      typeof m.name !== 'string' ||
      !/^[\p{L}\p{N}()_+ .-]+\.gguf$/iu.test(m.name) ||
      seen.has(m.name.toLowerCase()) ||
      !Number.isSafeInteger(m.size) ||
      m.size <= 0 ||
      !/^[a-f0-9]{64}$/.test(m.sha256)
    )
      throw Error('Invalid model entry')
    seen.add(m.name.toLowerCase())
    const label = m.id ? lib.label(m.id) : 'Vision'
    return require('./model-library.cjs').filesOf(m).map((p, i, all) => ({
      label: all.length > 1 ? `${label} (file ${i + 1} of ${all.length})` : label,
      path: path.join(root, 'models', p.name),
      size: p.size,
      sha256: p.sha256,
    }))
  }).flat()
}
async function verifyFile(row, full) {
  try {
    const s = await fs.promises.lstat(row.path)
    if (!s.isFile() || !s.size || (row.size && s.size !== row.size)) return false
    if (full && row.sha256) {
      const h = hash.createHash('sha256')
      for await (const chunk of fs.createReadStream(row.path, { highWaterMark: 1024 * 1024 })) h.update(chunk)
      return h.digest('hex') === row.sha256
    }
    return true
  } catch {
    return false
  }
}
// The setup leaves the models out: they belong to the person, and an update does not touch them.
async function inspect({ root = base, full = false, models = true } = {}) {
  const checks = []
  const push = (label, ok, detail) => checks.push({ label, ok, detail })
  push(
    'System',
    process.platform === 'win32' && process.arch === 'x64',
    (process.platform === 'win32' ? 'Windows' : process.platform) +
      ' ' +
      process.arch +
      ' · ' +
      (os.freemem() / 2 ** 30).toFixed(1) +
      ' GiB RAM free',
  )
  let space
  try {
    const s = await fs.promises.statfs(root)
    space = s.bavail * s.bsize
  } catch {}
  push(
    'Drive',
    Number.isFinite(space) && space >= 512 * 2 ** 20,
    space == null
      ? 'Capacity unavailable'
      : (space / 2 ** 30).toFixed(1) + ' GiB free' + (space < 512 * 2 ** 20 ? ' · Low space' : ''),
  )
  for (const [label, ...files] of helpers) {
    const found = await Promise.all(files.map((file) => verifyFile({ path: path.join(root, file) })))
    const i = found.indexOf(false)
    push(label, i === -1, i === -1 ? files.length + ' files found' : 'Check ' + path.basename(files[i]))
  }
  try {
    for (const entry of models ? weights(root) : []) {
      const ok = await verifyFile(entry, full)
      push(
        entry.label,
        ok,
        ok
          ? full
            ? 'SHA-256 verified'
            : 'File size matches'
          : full
            ? 'Check file integrity'
            : 'Missing or incomplete',
      )
    }
  } catch {
    push('Models', false, 'Check models/manifest.json')
  }
  return { ok: checks.every((c) => c.ok), checks }
}
module.exports = { inspect, verifyFile, weights }
if (require.main === module)
  inspect({ full: process.argv.includes('--full') })
    .then((report) => {
      for (const r of report.checks) console.log(r.ok ? 'OK' : 'CHECK', r.label, '·', r.detail)
      if (!report.ok) process.exitCode = 1
    })
    .catch(() => {
      console.error('Could not complete the local installation check.')
      process.exitCode = 1
    })
