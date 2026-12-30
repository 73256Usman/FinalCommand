'use strict'
// Portable rotating logger writing under <FinalCommand>/logs/.
const fs = require('node:fs'),
  path = require('node:path')
const root = path.resolve(__dirname, '..')
// Tests set this so their activity stays out of the user's own logs.
const dir = process.env.FINALCOMMAND_LOGS || path.join(root, 'logs')
const MAX_BYTES = 5 * 1024 * 1024

function ensureDir() {
  try {
    fs.mkdirSync(dir, { recursive: true })
  } catch {}
}

function rotateIfNeeded(file) {
  try {
    const st = fs.statSync(file)
    if (st.size >= MAX_BYTES) {
      const prev = file + '.1'
      try { fs.unlinkSync(prev) } catch {}
      fs.renameSync(file, prev)
    }
  } catch {}
}

function append(name, text) {
  try {
    ensureDir()
    const file = path.join(dir, name)
    rotateIfNeeded(file)
    fs.appendFileSync(file, text, 'utf8')
  } catch {}
}

function logEngine(chunk) {
  if (!chunk) return
  const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8')
  if (!text) return
  append('engine.log', text)
}

function logEvent(kind, payload = {}) {
  const line = JSON.stringify({ ts: new Date().toISOString(), kind, ...payload }) + '\n'
  append('proxy-turns.jsonl', line)
}

// What was done from a phone, and who knocked in vain. Never what was written.
function logPhone(entry) {
  append('phone.jsonl', JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n')
}
function phoneLines(most = 50) {
  try {
    return fs.readFileSync(path.join(dir, 'phone.jsonl'), 'utf8').trim().split('\n').slice(-most).reverse().flatMap((line) => {
      // The last line can be half written when the PC lost power.
      try { return [JSON.parse(line)] } catch { return [] }
    })
  } catch {
    return []
  }
}

// How long each part of a spoken talk took. It holds times and the words that were sent to the chat, never any sound.
function logTalk(x) {
  append('voice.jsonl', JSON.stringify(x) + '\n')
}

module.exports = { dir, logEngine, logEvent, logTalk, logPhone, phoneLines }
