'use strict'
// The chat part opens thousands of small files one after another when it starts. The first time after new
// definitions, a protection program looks at each of them, and the start waits every time. This reads the
// same files side by side a moment earlier, so those looks happen together. It only reads.
const fs = require('node:fs'), path = require('node:path')
const root = path.resolve(__dirname, '..'), list = path.join(__dirname, 'early.json')
// { folder: 'name|name' }, below runtime/harness/node_modules
function files(folders = JSON.parse(fs.readFileSync(list, 'utf8'))) {
  const base = path.join(root, 'runtime', 'harness', 'node_modules')
  return Object.entries(folders).flatMap(([dir, names]) => names.split('|').map((n) => path.join(base, dir, n)))
}
const lanes = () => Math.min(16, Math.max(4, require('node:os').availableParallelism()))
// In a program of its own, so neither the window nor the chat part waits for it.
function start(node = path.join(root, 'runtime', 'harness', 'node.exe')) {
  try {
    const p = require('node:child_process').spawn(node, [__filename], { windowsHide: true, stdio: 'ignore', env: { SystemRoot: process.env.SystemRoot, UV_THREADPOOL_SIZE: String(lanes()) } })
    p.on('error', () => {})
    p.unref()
    return p
  } catch {}
}
async function read(all = files()) {
  let i = 0, got = 0
  await Promise.all(Array.from({ length: lanes() }, async () => {
    while (i < all.length) await fs.promises.readFile(all[i++]).then(() => got++, () => {})
  }))
  return got
}
module.exports = { start, read, files, list }
if (require.main === module) read().catch(() => {})
