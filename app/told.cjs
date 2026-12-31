'use strict'
// What the person has told in this chat, and what stands in a file that was read here, stays here. "When is the festival?" was taken for a question about
// the real world, also right behind "the festival in my village is on 23 August". So the app demanded a web search, and the only words the model had for
// it were the private ones: the name of the harbour master and the number of the locker went to a search engine, although the answer stood above.
const { parts, asks } = require('./look-up.cjs')
const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || '').join('\n'))
// After a long chat was shortened, what the person said stands in a summary. Their own words are quoted there as JSON.
const SUMMARY = /<compacted-summary>([^]*)<\/compacted-summary>/, QUOTED = /^[-*\s]*Earlier user note \(quoted\): (".*")\s*$/
const summed = (s) => s.split('\n').map((l) => { try { return JSON.parse(QUOTED.exec(l)?.[1]) } catch { return l } }).filter((l) => typeof l === 'string' && l.trim())
const SHORT = 600
// A short message is one piece, because "her new job" only makes sense beside "my sister". Of a long one each sentence stands for itself.
function pieces(s, questions = false) {
  const all = parts(s).filter((x) => questions || !asks(x)).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean), whole = all.join(' ')
  return !whole ? [] : whole.length <= SHORT ? [whole] : all.map((x) => x.slice(0, SHORT))
}
function lines(messages, start = messages.length, questions = false) {
  return messages.slice(0, start).flatMap((m) => {
    const s = text(m), sum = m.role === 'assistant' && SUMMARY.exec(s)?.[1]
    if (sum) return summed(sum).flatMap((x) => pieces(x, questions))
    return m.role === 'user' && !/^\s*</.test(s) ? pieces(require('./places.cjs').typed(s), questions) : []
  })
}
const LITTLE = new Set('the and for are was were has had have did does not you your our his her its their him them this that these those how what which who whom whose when where why much many more most than with from into about can could would should will tell say know again please der die das den dem ein eine und ist sind war wie was wer wann wo welche welcher mein meine que qué como cómo donde dónde cuando cuándo quien quién cual cuál los las una por para les des est quel quelle quand qui'.split(' '))
const words = (s) => [...new Set((String(s).normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter((w) => !LITTLE.has(w)))]
// "Festivals" and "festival", "leads" and "leader".
const like = (a, b) => a === b || (a.length > 3 && b.length > 3 && a.slice(0, Math.max(4, Math.min(a.length, b.length) - 2)) === b.slice(0, Math.max(4, Math.min(a.length, b.length) - 2)))
// The few pieces that speak of what is asked, in the order in which they were said. A word that stands in many of them says little.
function near(ask, all, most = 5) {
  const want = words(ask)
  if (!want.length || !all.length) return []
  const has = all.map((l) => { const w = words(l); return want.map((x) => w.some((y) => like(x, y))) })
  const worth = want.map((_, i) => { const n = has.filter((h) => h[i]).length; return n ? Math.log(1 + all.length / n) : 0 })
  return all.map((l, i) => [has[i].reduce((s, h, j) => s + (h ? worth[j] : 0), 0), i, l]).filter(([n]) => n > 0).sort((a, b) => b[0] - a[0] || b[1] - a[1]).slice(0, most).sort((a, b) => a[1] - b[1]).map(([, , l]) => l)
}
// ---- A search that carries what was told, or what stands in a file ----
const WEB = /^(?:research_web|web_fetch|web_search)$/, FAILED = /^\s*(?:<[a-z_-]+>\s*)?(?:Error\b|\{\s*"error"|the user rejected|approval for tool)/i
const real = (m) => m.role === 'user' && !/^\s*</.test(text(m)), steps = (messages) => new Map(messages.flatMap((m) => m.tool_calls || []).map((c) => [c.id, c.function]))
// A yes to "May I search for Runa Falkenrath?" is the wish of the person.
const YES = /^\W*(?:yes|yeah|yep|sure|ok|okay|go ahead|do it|please do|ja|oui|s[ií])(?!\p{L})/iu
// "1,240" and "1240" are the same amount.
const bare = (s) => String(s).normalize('NFC').toLowerCase().replace(/(?<=\d)[.,](?=\d)/g, '')
const tokens = (s) => new Set((bare(s).match(/[\p{L}\p{N}]+/gu) || []).filter((w) => (w.length > 2 || /\d/.test(w)) && !LITTLE.has(w)))
// The words of a search that only stand in what the person told earlier (chat) or in files (file), and the pieces they come from. What the message of now
// names, what a page has shown and what was searched for before is out already.
function carried(messages, query) {
  const own = (m) => require('./places.cjs').typed(text(m)), start = messages.findLastIndex(real), before = messages.slice(0, Math.max(start, 0)), ask = messages.slice(Math.max(start, 0)).filter((m) => m.role === 'user' && (real(m) || /^\s*<added-by-person>/.test(text(m)))).map(own).join('\n')
  const calls = steps(messages), web = messages.filter((m) => m.role === 'tool' && WEB.test(calls.get(m.tool_call_id)?.name) && !FAILED.test(text(m)))
  // A yes counts for what was offered or asked, not for all that the answer said.
  const last = ask.length < 80 && YES.test(ask) ? (text(before.findLast((m) => m.role === 'assistant')).match(/[^.!?\n]*(?:\?|\bsearch[^.!?\n]*)/gi) || []).join('\n') : ''
  const known = tokens([ask, last, ...web.map((m) => text(m) + ' ' + calls.get(m.tool_call_id).arguments)].join('\n')), year = new Date().getFullYear()
  // The model likes to put the year of now behind a search, and it stands in many files.
  const rest = new Set([...tokens(query)].filter((w) => !known.has(w) && !(/^\d{4}$/.test(w) && Math.abs(w - year) < 2)))
  const from = (all) => { const there = new Set(all.flatMap((l) => [...tokens(l)])), words = [...rest].filter((w) => there.has(w) && rest.delete(w)); return { words, told: words.length ? near(words.join(' '), all, 4) : [] } }
  const chat = from(lines(before, before.length, true)), asked = before.findLast(real)
  return { chat, file: from(rest.size ? shown(messages) : []), ask, before: asked ? own(asked) : '' }
}
// A number, or a word that is written large somewhere in what was told.
const marked = (words, told) => { const large = new Set(told.flatMap((l) => l.match(/\p{Lu}[\p{L}\p{N}]*/gu) || []).map(bare)); return words.filter((w) => /\d/.test(w) || large.has(w)) }
const wanted = (call) => {
  try {
    const f = call.function || call, a = typeof f.arguments === 'string' ? JSON.parse(f.arguments) : f.arguments
    return f.name === 'research_web' && !/^(?:fetch|read|get|browse|open|page|github|gh|repo)/i.test(String(a?.action || '').trim()) ? String(a?.query || a?.q || a?.topic || a?.term || '').trim() : ''
  } catch { return '' }
}
// Which of these searches must not go out, with the words that are private. "ask": the model is not sure, or this computer is too slow
// for the question, so the person decides.
async function held(engine, messages, calls, signal) {
  const out = []
  for (const query of new Set((calls || []).map(wanted).filter(Boolean))) {
    const { chat, file, ask, before } = carried(messages, query), need = require('./need.cjs')
    for (const part of [chat, file]) {
      const { words, told } = part
      if (!words.length) continue
      const gives = await need.gives(engine, query, told, signal, ...(part === file ? [0.45, 0.3] : [])), some = marked(words, told)
      if (gives === false || (gives === undefined && !some.length)) continue
      const wished = await need.wished(engine, query, ask, before, signal)
      // A wish for a name is no wish to send a date, an amount or somebody else with it, so there the person decides too.
      const more = wished && ([...chat.words, ...file.words].some((w) => /\d/.test(w)) || (await need.beside(engine, query, ask, before, told, signal)) !== false)
      if (!wished || more) out.push({ query, words: some.length ? some : words, ...(part === file && { file: true }), ...(gives && wished === false ? {} : { ask: true }) })
      break
    }
  }
  return out
}
const same = (a, b) => String(a).replace(/\s+/g, ' ').trim() === String(b).replace(/\s+/g, ' ').trim()
const find = (list, query) => (list || []).find((h) => same(h.query, query))
const refusal = ({ words, file }) => `Nothing was sent. This search holds ${file ? 'what stands in a file of the person' : 'what the person told you in this chat'} (${words.slice(0, 6).join(', ')}), and that is private. If the answer stands ${file ? 'there' : 'in this chat'}, give it now and do not search. If a part of the question is about the world outside, search for that part alone, without these words. Only the person can decide to send them: then ask first and name them.`

// ---- A question that the chat itself answers ----
const FEW = 2500, NOTE = 'The person asks about something that was said earlier in this chat: '
// What a step has read from the files of the person stands in the chat too. "When does my rent go up?" opened the letter, and behind it "And when is the heating serviced?" was taken for
// a question about the world: the model typed the date out of that letter into a search. A file can hold anything, so nothing of it is quoted in the words of the app.
const SHOWN = 'The person asks about something that stands in their own files, and an earlier step in this chat has read it. Give the answer from there, with the names, dates and numbers as they are written there. What a later step has changed counts. Only if that text is not above any more, read the file again. It is not about the world outside, so nothing of it is searched for on the web.'
// The lines that the tools of this computer have shown (a file, a table, a mail) and those of attached files. A page of the web is no secret and no file of the person, also when its long
// text was put aside in a file, see harmless.cjs. The name of that file tells the tool. compare_sources is not among the pages, because it can quote a file of the project.
const PAGE = '(?:research_web|web_\\w+|browse_page|search_sources|market_facts|repo_search)', PAGES = new RegExp(`^${PAGE}$`), ASIDE = new RegExp(`spill[\\\\/]+${PAGE}-[\\da-f]{12}\\.txt|[\\\\/][\\da-f]{12}-${PAGE}`)
function shown(messages, start = messages.length) {
  const calls = steps(messages), from = (m) => { const c = calls.get(m.tool_call_id); return m.role === 'user' ? require('./places.cjs').quoted(text(m)) : m.role !== 'tool' || PAGES.test(c?.name) || ASIDE.test(c?.arguments) ? '' : text(m) }
  const rows = require('./plain-results.cjs').view(messages.slice(0, start)).flatMap((m) => from(m).split(/\n|\\n/)).map((l) => l.replace(/^\s*\d+: /, '').replace(/\s+/g, ' ').trim())
  return [...new Set(rows)].filter(Boolean).flatMap((l) => (l.length > 300 ? parts(l).flatMap((x) => x.match(/.{1,300}(?:\s|$)|.{1,300}/gu)) : [l]))
}
async function answers(engine, ask, messages, start, signal) {
  // The lines that share a word with the question come first, because others beside them make the model unsure. "Who is in charge of the port?" shares
  // none with "the harbour master is called Ottilie", so where little was told the model then sees all of it.
  const yes = async (l, file) => l.length && (await require('./need.cjs').answered(engine, ask, l, signal, file))
  const found = async (all, file) => { const some = near(ask, all), few = all.length <= 25 && all.join('\n').length <= FEW; return (await yes(some, file)) ? some : few && all.length > some.length && (await yes(all, file)) ? all : [] }
  const told = await found(lines(messages, start))
  if (told.length) return NOTE + JSON.stringify(told) + '. The answer stands there. Give it now, with the names, dates and numbers as they are written there, and use no tool. It is not about the world outside, so nothing of it is searched for on the web. Where two lines differ, the later one counts.'
  return (await found(shown(messages, start).filter((l) => !/^(?:<\/?(?:path|type|content)>|\(End of file)/.test(l)), true)).length ? SHOWN : ''
}
module.exports = { lines, shown, near, held, find, wanted, refusal, answers }
