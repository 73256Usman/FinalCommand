'use strict'
const crypto = require('node:crypto'),
  path = require('node:path'),
  fs = require('node:fs')
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex')
// Keep the source fingerprint in the local bridge only. Never trust a reported
// checksum from the LLM, a commit message, a path in a remote file or a shell log.
function record(raw, returned, revision) {
  if (
    !raw ||
    typeof returned !== 'string' ||
    raw.encoding !== 'base64' ||
    !raw.content ||
    !/^[0-9a-f]{40}$/.test(revision)
  )
    return
  const bytes = Buffer.from(raw.content, 'base64')
  if (bytes.length > 32768 || bytes.length !== raw.size || !Buffer.from(returned, 'utf8').equals(bytes))
    return
  return { hash: hash(bytes), bytes: bytes.length, revision: revision.slice(0, 9) }
}
function compare(turn, folder, messages) {
  const proof = turn?.sourceProof,
    i = turn?.integrationIntent
  if (
    !proof ||
    !folder ||
    !i?.multiple ||
    i.select !== 'github_repository' ||
    !/\b(?:verif\w*|read.{0,40}back|check|compare|make sure)\b/i.test(i.text) ||
    !/\b(?:exact\w*|identical|unchanged|copy|as it is|verbatim)\b/i.test(i.text) ||
    /\b(?:summari[sz]e|explain|analy[sz]e|translate|execute|run|push|commit|build|print|quote|publish)\b/i.test(
      i.text,
    )
  )
    return
  const end = messages.findLast((m) => m.role === 'tool')
  const last = messages.findLast((m) => m.tool_calls?.length)?.tool_calls.at(-1)
  if (last?.function?.name !== 'read' || !last.id || last.id !== end?.tool_call_id) return
  let file
  try {
    const a = last.function.arguments
    file = (typeof a === 'string' ? JSON.parse(a) : a).file_path
  } catch {
    return
  }
  if (typeof file !== 'string') return
  const name = path.basename(file)
  if (
    !/^[a-z0-9][a-z0-9_.-]{0,100}\.(txt|md|rst|csv|json)$/i.test(name) ||
    !i.text.toLowerCase().includes(name.toLowerCase())
  )
    return
  const target = path.join(folder, name)
  if (path.resolve(folder, file).toLowerCase() !== target.toLowerCase()) return
  const result =
    typeof end.content === 'string' ? end.content : end.content?.map((x) => x.text || '').join('\n')
  if (
    !result?.toLowerCase().includes('<path>' + target.toLowerCase() + '</path>') ||
    !result.includes('<type>file</type>') ||
    !result.includes('<content>')
  )
    return
  try {
    const stat = fs.lstatSync(target)
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.nlink !== 1 ||
      stat.size > 32768 ||
      fs.realpathSync.native(target).toLowerCase() !== target.toLowerCase()
    )
      return 'I could not verify the local copy. Check the file path and size.'
    const saved = fs.readFileSync(target)
    if (saved.length !== proof.bytes || hash(saved) !== proof.hash)
      return (
        'The saved file differs from the source at revision ' +
        proof.revision +
        '. Check the content and line endings before continuing.'
      )
    return (
      'Verified **' +
      name +
      '** against GitHub revision ' +
      proof.revision +
      '. All ' +
      saved.length +
      ' bytes match, including line endings.'
    )
  } catch {
    return 'I could not verify the saved file. Check its location and retry.'
  }
}
module.exports = { record, compare }

// Only a single, explicit new-file request may use the fetched text as a
// write proposal. All permission checks and the actual write stay in Work.
function proposal(turn, folder, body) {
  const i = turn?.integrationIntent,
    proof = turn?.sourceProof
  if (
    !i?.explicit ||
    !i.multiple ||
    !proof ||
    !folder ||
    !body.stream ||
    turn.exactProposed ||
    turn.skippedQuestion ||
    i.select !== 'github_repository' ||
    !body.tools?.some((t) => t.function?.name === 'write')
  )
    return
  if (
    typeof turn.sourceText !== 'string' ||
    !turn.sourceText.trim() ||
    turn.sourceText.length > 7200 ||
    hash(Buffer.from(turn.sourceText)) !== proof.hash ||
    /<\/?(?:function|tool_call|parameter)\b/i.test(turn.sourceText)
  )
    return
  const text = i.text
  if (
    text.length > 440 ||
    !/\breadme\b/i.test(text) ||
    !/\b(?:save|write|copy)\b/i.test(text) ||
    !/\b(?:exact\w*|verbatim|unchanged|as it is)\b/i.test(text) ||
    !/\b(?:verify|check|read.{0,40}back|compare|make sure)\b/i.test(text)
  )
    return
  if (
    /["'$\x60\n\r<>]|\b(?:if|avoid|not|skip|instead|how to|what if|example|explain|summari[sz]e|analy[sz]e|translate|execute|run|delete|push|commit|build|print|quote|publish|replace|overwrite|append|change|remove|except|before)\b/i.test(
      text,
    )
  )
    return
  const files = [...text.matchAll(/(?:^|\s)([A-Za-z0-9][A-Za-z0-9_-]{0,79}\.txt)(?=$|[\s,.!?])/g)]
  if (files.length !== 1) return
  const name = files[0][1],
    before = text.slice(0, files[0].index).trim()
  if (
    !/\b(?:save|write|copy)\b.*\b(?:in|as|to|into)$/i.test(before) ||
    /^(?:con|nul|prn|aux|com\d|lpt\d|credentials?|secrets?|passwords?|tokens?)\./i.test(name)
  )
    return
  const last = body.messages.findLast((m) => m.tool_calls?.length)?.tool_calls.at(-1)
  const result = body.messages.findLast((m) => m.role === 'tool')
  if (
    !last?.id ||
    last.function?.name !== 'github_repository' ||
    last.id !== result?.tool_call_id ||
    !turn.sourceIsReadme
  )
    return
  try {
    fs.lstatSync(path.join(folder, name))
    return
  } catch (e) {
    if (e.code !== 'ENOENT') return
  }
  return { action: 'write', file_path: name, content: turn.sourceText }
}
module.exports.proposal = proposal
