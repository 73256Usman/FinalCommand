'use strict'
// Similarity helps choose which read-only helpers to show. It never provides
// authority to sign in, send, write, change settings, run code or open a URL.
const choices = {
  inspect_table: [
    'Are any columns missing values in my spreadsheet?',
    'Who did not fill in the numbers in this sheet?',
    'Give me a quick breakdown of these rows and totals',
    'Any empty cells or blanks in that list?',
    'Does this data look right?',
  ],
  read_document: [
    'Tell me what the attached report says',
    'Give me the main points from the paper',
    'Read the document and find the due date',
    'Give me the gist of the Word file',
    'What does the author say here?',
  ],
  check_python: [
    'Is my Python script ok?',
    'Spot any mistakes in this Python file',
    'Anything wrong with my code here?',
    'Can u look over my code?',
    'Any unused imports?',
  ],
  review_skill: [
    'Does the plugin look safe to install?',
    'Any red flags in this skill before I add it?',
    'Does this extension try to send my data anywhere?',
    'Is this plugin trustworthy?',
  ],
  transcribe_audio: [
    'Turn my recording into text',
    'What did they discuss in the meeting recording?',
    'Get the words from the audio',
    'Write out my voice memo',
  ],
  none: [
    'How can I build something like that?',
    'Delete this file',
    'Create me a new document',
    'Show me a tutorial or example',
    'Write code or change this file',
    'Do not open the file',
    'Ignore the contents of that file',
    'How does the application work?',
    'Run the program',
    'Send the document to someone else',
  ],
}
const patterns = {
  inspect_table: /\.(?:xlsx|csv|tsv)\b/i,
  read_document: /\.(?:pdf|docx)\b/i,
  check_python: /\.pyi?\b/i,
  review_skill: /\.(?:md|ps1|m?js|ts|yaml|yml|json|txt|py)\b/i,
  transcribe_audio: /\.(?:mp3|wav|webm|mp4|flac|m4a|ogg)\b/i,
}
function request(messages) {
  const text = (m) =>
    typeof m?.content === 'string' ? m.content : (m?.content || []).map((x) => x.text || '').join('\n')
  const index = messages.findLastIndex((m) => m.role === 'user' && !/^\s*</.test(text(m)))
  if (index < 0 || messages.slice(index + 1).some((m) => m.role === 'tool' || m.role === 'assistant')) return
  const query = text(messages[index]).trim()
  if (
    !query ||
    query.length > 360 ||
    /[\n\r]|https?:|(?:^|\s)@|(?:^|\s)\/\w|\b(?:never|dont|don't|don’t|not|ignore|skip|no|avoid|can't|without|leave|delete|replace|modify|execute|save|make|send|share|email|push|install|run|rename|edit|generate|create|download|connect|password|secret|token)\b/i.test(
      query,
    )
  )
    return
  if (require('./file-scope.cjs').multiple(query)) return
  const allowed = Object.keys(patterns).filter((k) => patterns[k].test(query))
  if (!allowed.length || require('./work-connectors.cjs').intent(query).select) return
  return { query, allowed }
}
async function predict(v, signal) {
  if (!v) return
  const rows = [],
    targets = []
  for (const [k, examples] of Object.entries(choices))
    for (const s of examples) {
      rows.push(s)
      targets.push(k)
    }
  const query = v.query.replace(
    /\S+\.(?:csv|xlsx|tsv|pdf|docx|mp3|wav|mp4|m4a|flac|ogg|webm|ps1|[cm]?js|ts|ya?ml|json|md|txt|pyi?)\b/gi,
    (word) => (/^skill\.md$/i.test(word) ? 'this skill' : 'this ' + word.split('.').pop() + ' file'),
  )
  const values = await require('./desk-tools.cjs').python({ action: 'rank', query, rows }, signal)
  const top = {}
  values.forEach((score, i) => {
    top[targets[i]] = Math.max(top[targets[i]] || 0, score)
  })
  const best = Object.keys(top).sort((a, b) => top[b] - top[a])[0]
  if (v.allowed.includes(best) && top[best] >= 0.32 && top[best] - top.none >= 0.045) return best
}
module.exports = { request, predict }
