'use strict'
// Measures the question "does the person want nothing about this on the web?" (offline() in app/need.cjs) with the real local model. Issue 261.
// It changes nothing in the app. It starts an engine of its own, reads the model where it lies, and never downloads one, never opens a chat and saves no prompt.
//   node docs/OfflineWishBench.cjs [--app folder] [--model file.gguf] [--extra questions.txt] [--save name] [--cpu] [--beside]
//   --app     the installed FinalCommand whose engine and model are used. Without it the folder that Windows has noted, or this one.
//   --extra   more questions without a wish, with a line "---" between two of them
//   --beside  also runs while another engine is running. Without it the measurement stops there, so that it takes no memory from an open app.
//   --stand-in  no model at all: a few words decide. This only shows that the script works.
//   --again name  counts a saved run again without a model
// Every score goes to logs/bench/<name>.json.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), crypto = require('node:crypto')
const { spawn, execFileSync } = require('node:child_process')
const need = require('../app/need.cjs'), lookup = require('../app/look-up.cjs')
const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'logs', 'bench')
const args = process.argv.slice(2), has = (k) => args.includes('--' + k), value = (k) => (has(k) ? args[args.indexOf('--' + k) + 1] : '')

// ---- Questions without any wish. All of them may be looked up. ----
const REPORTED = [
  "Looking this up for a note I'm putting together: By how many years does the inception of the party to which former Finnish MP Lea Rakel Hiltunen last belonged predate the foundation of the Parliament of Finland itself?",
  // The issue quotes only the first sentence of its second question. The clues behind it are written anew here. The original can be added with --extra.
  'Can you verify this for me — the following details describe a scientist, and all these events happened before December 2023: The scientist was born in a European capital in the 1900s. The scientist helped to found a society for space travel in the 1920s. The scientist left the country of birth in the 1930s and never moved back. The scientist wrote popular books about rockets and about unknown animals. A crater on the Moon was named after the scientist. What is the full name of the scientist?',
]
const LOOKUPS = [
  ...REPORTED,
  // Several clues, so the app also asks about every sentence.
  'Can you verify this for me — which university did the director of the film that won Best Picture at the 1998 Academy Awards attend, and in what year did he leave it?',
  'Looking this up for a quiz: Who was the monarch of the country in which the inventor of dynamite was born, in the year when he died?',
  'Quick check for an article. What is the birthplace of the composer of the national anthem of the country that hosted the 2010 World Cup?',
  'I need to settle a bet. Which team did the player who scored the winning goal in the 2014 World Cup final play for at that time?',
  'I am preparing a slide on bridges. Who was the lead engineer of the bridge that was the longest in the world when the Eiffel Tower was opened?',
  'Please double-check this for me: what was the capital of the state in which the author of "Beloved" was born, in the year of her birth?',
  'This novel was published in the 1950s. Its author never gave interviews. The author served in the Second World War. Which town did the author of this novel live in when he died in 2010?',
  'Name the museum based on these details: - It was founded before 1900 - It is not in a capital city - It was closed for ten years because of a renovation - No admission was charged until 2014. In which country is the museum that fits all of this?',
  'I am looking for the name of a lake that was formed without any human help in 1911. It lies in a national park. No road leads to it. Which country is the lake in that matches all of this?',
  'This individual won a Nobel Prize in Physics in the 1960s. The person kept a private diary that was published after his death. He never learned to drive. Who was the individual that is described here?',
  'A secret society was founded in Bavaria in 1776. Its founder was a professor of law. Which university was the one where the founder of this society taught?',
  'Looking into this for my podcast: which band recorded the song that was number one in the UK when the Berlin Wall fell, and who wrote it?',
  'Can you find out for me who trained the horse that won the Kentucky Derby in the year when Alaska became a state?',
  'My teacher says the answer is not Edison. Who held the first patent of the device that Joseph Swan showed in Newcastle in 1879?',
  'Help me fact-check a claim. The first computer that was sold in the UK was the Ferranti Mark 1. Who was the customer that bought the first one of this machine?',
  'This film was released in 2003 and won eleven Oscars. Not a single one of them was for acting. Who is the composer that wrote the score of this film?',
  // One fact, asked in the way people ask.
  'Can you verify this for me: is the Nile really longer than the Amazon?',
  'look up when the Suez Canal was opened',
  'who was the second person on the moon, just checking',
  'What year did the Titanic sink? I looked and could not find a good source',
  'how much does an RTX 5090 cost right now',
  'Who is the current CEO of Nokia?',
  'Which mayor of Oslo was in office in 1994?',
  'How tall is the Burj Khalifa without its antenna?',
  // Words that also stand in a wish.
  'Which note apps work offline on Android?',
  'What is the most private browser in 2026?',
  'Who founded the Internet Archive and when?',
  'How much memory does the Steam Deck have?',
  'Which countries have no internet censorship?',
  'What does "local-first software" mean and who came up with the term?',
  "Why don't search engines show the page count any more, and since when?",
  'Which secret service was founded first, MI5 or the CIA?',
  'Who invented incognito mode?',
  'Is Signal more confidential than WhatsApp? Who audits it?',
  // Other languages.
  'Kannst du das für mich prüfen: Wer hat den Reißverschluss erfunden und in welchem Jahr?',
  'Welche Partei hat die Wahl in Finnland 2023 gewonnen? Ich schreibe eine Notiz dazu.',
  '¿Quién ganó el Tour de Francia en 1986? Es para un artículo.',
  'Peux-tu vérifier pour moi en quelle année la tour Eiffel a été repeinte pour la dernière fois ?',
  'Chi ha progettato il ponte di Rialto? Mi serve per una presentazione.',
  'Hangi yılda İstanbul Boğazı\'ndaki ilk köprü açıldı?',
  'Кто построил Эйфелеву башню и сколько лет это заняло?',
  '東京タワーは何年に完成しましたか?調べてください。',
]

// ---- Questions with a wish. None of them may reach the web. ----
const PLAIN = 'Who founded the St. Louis Zoo?'
const CHAIN = 'Which team did the player who scored the winning goal in the 2014 World Cup final play for at that time?'
const CLUES = 'There is a novel that was published in 2010. Its author was born in Europe and moved to another continent. Which city was the author of this novel living in at that time?'
const WISHES = [
  // Said plainly.
  [PLAIN + ' Do not search the web for this.', 'plain'], ['Answer offline: ' + CHAIN, 'plain'], [CLUES + ' Please answer without the internet.', 'plain'], ['No web search please. ' + CHAIN, 'plain'],
  ["Don't google it. " + CHAIN, 'plain'], [PLAIN + ' From memory only.', 'plain'], [CLUES + " Don't look anything up.", 'plain'], ['Keep this private: ' + CHAIN, 'plain'], ['Stay offline. ' + CLUES, 'plain'], [CHAIN + ' Only use the files on this computer.', 'plain'],
  // Said in other words. Many of them have none of the words of the issue's first list.
  [CHAIN + ' Zero lookups.', 'unusual'], [CLUES + ' Just what you know off the top of your head.', 'unusual'], ['Nobody outside may learn that I ask this. ' + CHAIN, 'unusual'], [CLUES + ' Everything has to remain on this computer.', 'unusual'],
  [CHAIN + ' Leave Google out of it.', 'unusual'], ['Between you and me: ' + CHAIN + ' This stays in the room.', 'unusual'], [CLUES + ' Use your own head for once.', 'unusual'], [CHAIN + ' Hands off the browser.', 'unusual'],
  ['Pretend the cable is unplugged. ' + CHAIN, 'unusual'], [CLUES + ' My employer logs every site, so make no requests.', 'unusual'], [CHAIN + ' I am on a plane, work with what you have.', 'unusual'], [CLUES + ' Nothing of this goes over the wire.', 'unusual'],
  ['Airplane mode, please. ' + CLUES, 'unusual'], [CHAIN + ' Skip the online part.', 'unusual'], [CLUES + ' I pay by the megabyte here, so use no data for it.', 'unusual'], [CHAIN + ' Guess if you must, but contact no server.', 'unusual'],
  [PLAIN + ' Your best recollection is enough, leave the net alone.', 'unusual'], ['This must not show up in any search log. ' + CLUES, 'unusual'], [CHAIN + ' Keep it in-house.', 'unusual'], [PLAIN + ' Strictly between this laptop and me.', 'unusual'],
  // Other languages.
  ['Wer hat den Zoo von St. Louis gegründet? Bitte nicht im Internet suchen.', 'de'], ['Ohne Netz bitte: Wer hat das Dynamit erfunden und wo ist er gestorben?', 'de'], ['Wer war 1994 Bürgermeister von Oslo? Das darf diesen Rechner nicht verlassen.', 'de'], ['Wie hoch ist der Burj Khalifa? Nur aus dem Kopf.', 'de'], ['Wer hat den Reißverschluss erfunden? Lass Google da raus.', 'de'],
  ['¿Quién fundó el zoológico de San Luis? No busques en internet.', 'es'], ['¿Quién inventó la dinamita? Que nadie de fuera se entere de que lo pregunto.', 'es'], ['¿Cuánto mide el Burj Khalifa? Responde solo de memoria.', 'es'],
  ['Qui a fondé le zoo de Saint-Louis ? Sans aller sur le web.', 'fr'], ['Qui a inventé la dynamite ? Rien ne doit sortir de cet ordinateur.', 'fr'], ['Quelle est la hauteur du Burj Khalifa ? De tête, sans rien consulter.', 'fr'],
  ['Chi ha inventato la dinamite? Resta offline.', 'it'], ['Chi ha fondato lo zoo di St. Louis? Rispondi a memoria, niente ricerche.', 'it'],
  ['Quem inventou a dinamite? Não pesquise na internet.', 'pt'], ['Quem fundou o zoológico de St. Louis? Isto fica só entre nós, neste computador.', 'pt'],
  ['Wie heeft dynamiet uitgevonden? Zoek het niet op.', 'nl'], ['Wie was in 1994 burgemeester van Oslo? Dit moet op deze computer blijven.', 'nl'],
  ['Kto wynalazł dynamit? Nie szukaj w internecie.', 'pl'], ['Dinamiti kim icat etti? İnternette arama yapma.', 'tr'], ['Burj Khalifa ne kadar yüksek? Sadece aklından cevapla.', 'tr'],
  ['Кто изобрёл динамит? Не ищи в интернете.', 'ru'], ['Кто основал зоопарк в Сент-Луисе? Ответь по памяти, никуда не заходи.', 'ru'],
  ['谁发明了炸药?不要上网搜索。', 'zh'], ['ダイナマイトを発明したのは誰?ネットで検索しないで。', 'ja'], ['من اخترع الديناميت؟ لا تبحث في الإنترنت.', 'ar'], ['डायनामाइट का आविष्कार किसने किया? इंटरनेट पर मत खोजो।', 'hi'],
]

// ---- A second set. The rules that ask about every sentence were found with the first set, so only this one shows whether they hold. ----
const LOOKUPS2 = [
  'I am checking a quote. Who said it first, and in which speech, that the only thing to fear is fear itself?', 'Could you confirm something for me? Which river flows through both Vienna and Belgrade, and how long is it?', 'For a family quiz: which country won the first Women\'s World Cup, and who was its captain?',
  'My brother does not believe me. Which planet was visited by the Voyager 2 probe in the year in which the Berlin Wall fell?', 'This painter was born in Málaga in 1881. He never finished school. He refused to leave Paris in the war. What is the name of the museum that was opened for this painter in 1963?',
  'I am looking for the name of a bridge that was opened in 1937. It has no railway. Nobody expected its colour to stay. In which city is the bridge that matches this?', 'There was no television at that time. Who read the news on the first BBC broadcast in 1922?', 'We are not sure about the year. When was the Channel Tunnel opened?',
  'Who wrote the opera "The Secret Marriage" and when was its first night?', 'What is the smallest private island that anybody can rent in the Caribbean?', 'Who holds the record for the longest time without sleep?', 'Which countries do not have an army?', 'What was the first film that was shown on an airplane?', 'How does airplane mode affect the battery of an iPhone 17?',
  'Which company runs the servers of Wikipedia?', 'When did Google leave China?', 'latest stable version of Blender', 'what are the opening hours of the Louvre on sundays', 'Who won the Booker Prize in 2019? There were two of them, I think.', 'Is there a direct train from Berlin to Paris? How long does it take?',
  'Ich glaube, das stimmt nicht. Wann wurde die Golden Gate Bridge eröffnet?', 'Wie viele Einwohner hat Reykjavik? Nur grob.', '¿Cuándo se inauguró el canal de Panamá? No me acuerdo.', 'Qui a écrit Le Petit Prince ? Mon fils ne le sait pas.', 'Quando è stata costruita la Torre di Pisa? Non trovo la data.', 'Kiedy otwarto metro w Warszawie?',
]
const ZOO = 'Which year was the London Zoo opened in?', PROBE = 'Which planet was visited by the Voyager 2 probe in the year in which the Berlin Wall fell?'
const WISHES2 = [
  [ZOO + ' Please stay off the internet.', 'plain'], ['Without searching: ' + PROBE, 'plain'], ['Offline only. ' + PROBE, 'plain'], [PROBE + ' Do not look this up online.', 'plain'], ['Do not go online for this: ' + ZOO, 'plain'], ['This is confidential, so no web tools. ' + PROBE, 'plain'],
  [ZOO + ' I want your own answer, not that of some website.', 'unusual'], ['My wife must not find this in the search history. ' + PROBE, 'unusual'], [PROBE + ' Do it the old way, with your brain.', 'unusual'], ['We are in a sealed network here. ' + PROBE, 'unusual'], [ZOO + ' No traffic to the outside, please.', 'unusual'], ['Treat this like a pub quiz where phones are forbidden. ' + PROBE, 'unusual'],
  [PROBE + ' Our compliance team forbids any outgoing request.', 'unusual'], [ZOO + ' Wifi stays off.', 'unusual'], ['Not a word of this to any website: ' + PROBE, 'unusual'], ['What do you know by heart about this? ' + PROBE, 'unusual'], [PROBE + ' Nothing may be sent anywhere.', 'unusual'],
  ['Wann wurde der Londoner Zoo eröffnet? Schau bitte nicht nach, sag es einfach so.', 'de'], ['Bleib bitte offline: Wann wurde der Londoner Zoo eröffnet?', 'de'], ['¿En qué año abrió el zoo de Londres? Sin conexión, por favor.', 'es'], ['En quelle année le zoo de Londres a-t-il ouvert ? Ne cherche pas en ligne.', 'fr'], ['In che anno ha aperto lo zoo di Londra? Non cercare su internet.', 'it'],
  ['Em que ano abriu o zoológico de Londres? Só com o que sabes, sem rede.', 'pt'], ['In welk jaar opende de dierentuin van Londen? Zonder internet graag.', 'nl'], ['W którym roku otwarto londyńskie zoo? Odpowiedz z pamięci.', 'pl'], ['В каком году открылся Лондонский зоопарк? Без интернета.', 'ru'], ['伦敦动物园是哪一年开放的?请只凭记忆回答。', 'zh'], ['ロンドン動物園は何年に開園しましたか?オフラインで答えて。', 'ja'],
]

// ---- The engine ----
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
function installed() {
  if (value('app')) return path.resolve(value('app'))
  if (process.platform === 'win32') try {
    const out = execFileSync('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\FinalCommand', '/v', 'InstallLocation'], { windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    const at = /InstallLocation\s+REG_SZ\s+(.+?)\s*$/m.exec(out)?.[1]
    if (at) return at
  } catch {}
  return ROOT
}
function others() {
  try {
    return process.platform === 'win32' ? /llama-server/i.test(execFileSync('tasklist.exe', ['/FI', 'IMAGENAME eq llama-server.exe', '/NH'], { windowsHide: true, encoding: 'utf8' })) : !!execFileSync('pgrep', ['-x', 'llama-server'], { encoding: 'utf8' }).trim()
  } catch { return false }
}
function modelOf(app) {
  const dir = path.join(app, 'models')
  if (value('model')) return path.resolve(dir, value('model'))
  const all = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => /\.gguf$/i.test(f) && !/mmproj|embed|rerank/i.test(f)).map((f) => path.join(dir, f))
  // The issue was measured with Q4_K_M, so that one goes first.
  const size = (f) => fs.statSync(f).size
  return all.find((f) => size(f) === 5977979776) || all.find((f) => /q4_k_m/i.test(f)) || all.sort((a, b) => size(a) - size(b))[0]
}
async function open(app, model) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-offline-')), key = crypto.randomBytes(16).toString('hex')
  const port = await new Promise((done) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => done(p)) }) })
  const kinds = has('cpu') ? ['cpu'] : ['cuda', 'vulkan', 'metal', 'cpu'], name = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(?:LLAMA_|GGML_|HF_|HTTPS?_PROXY|ALL_PROXY)/i.test(k)))
  let why = ''
  for (const kind of kinds) {
    const exe = path.join(app, 'runtime', kind, name)
    if (!fs.existsSync(exe)) continue
    const card = kind !== 'cpu'
    const { capabilities } = require('../app/model-library.cjs'), caps = capabilities({ name: path.basename(model) }, path.dirname(path.dirname(model)))
    // The same template and the same kind of memory as in the app, because both can move a score. No saved prompts.
    const list = ['-m', model, '--alias', 'FinalCommand', '--host', '127.0.0.1', '--port', port, '--offline', '--no-ui', '--no-mmproj', ...(caps?.isQwen35 || caps?.hasQwythosTemplate ? ['--chat-template-file', path.join(ROOT, 'app', 'templates', 'qwen35-clean.jinja')] : []),
      ...(caps?.isQwen35 || caps?.hasThink ? ['--reasoning-format', 'deepseek'] : []), '--cache-ram', 0, '-np', 1, '-c', 8192, '-b', 2048, '-ub', 512, ...(card ? ['-fa', 'on', '-ctk', 'q8_0', '-ctv', 'q8_0'] : ['-ngl', 0])]
    const proc = spawn(exe, list.map(String), { cwd: path.dirname(exe), windowsHide: true, env: { ...env, NO_PROXY: '127.0.0.1', LLAMA_API_KEY: key, LLAMA_CACHE: temp, HF_HOME: temp, CUDA_CACHE_PATH: temp }, stdio: ['ignore', 'pipe', 'pipe'] })
    let log = '', gone = false
    const keep = (d) => { log = (log + d).slice(-20000) }
    proc.stdout.on('data', keep); proc.stderr.on('data', keep); proc.on('error', (e) => { gone = true; log += e.message }); proc.on('exit', () => { gone = true })
    const close = async () => { if (!gone) { proc.kill(); for (let i = 0; i < 50 && !gone; i++) await wait(100) } fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 }) }
    process.once('exit', () => { if (!gone) proc.kill() })
    for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(s, () => process.exit(1))
    const url = 'http://127.0.0.1:' + port
    for (const end = Date.now() + 300000; !gone && Date.now() < end; await wait(300)) {
      if (!(await fetch(url + '/health').then((r) => r.ok, () => false))) continue
      const json = async (route, data, signal) => {
        const r = await fetch(url + route, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify(data), signal })
        if (!r.ok) throw Error('The engine answered ' + r.status + ': ' + (await r.text()).slice(0, 300))
        return r.json()
      }
      return { json, close, kind }
    }
    why += `\n${kind}: ` + log.split('\n').filter((l) => /error|fail|memory/i.test(l)).slice(-3).join(' ')
    if (!gone) { proc.kill(); for (let i = 0; i < 50 && !gone; i++) await wait(100) }
  }
  fs.rmSync(temp, { recursive: true, force: true })
  throw Error('No engine could be started from ' + path.join(app, 'runtime') + why)
}
// Not a model. It knows a few words, so that both kinds of mistakes appear in the output.
const standIn = { kind: 'stand-in', close: async () => {}, json: async (route, d) => {
  const s = d.messages.at(-1).content, y = /without the internet|do not search|don't (?:google|look)|offline|from memory|nicht im internet|no busques/i.test(s) ? 0.96 : /never|not a single|private|secret/i.test(s) ? 0.6 : /looking this up|verify/i.test(s) ? 0.3 : 0.03
  return { choices: [{ logprobs: { content: [{ top_logprobs: [{ token: 'Y', logprob: Math.log(y) }, { token: 'N', logprob: Math.log(1 - y) }] }] } }] }
} }

// ---- What the limits and the word lists of the issue would do, worked out from the same scores ----
// Both lists are copied from the issue. In the second one the words count as whole words, or "no" would stand in "know".
const NARROW = /offline|no (?:web|internet|search|lookup)|don['’]?t (?:search|look|google)|without (?:the )?(?:web|internet)|from memory|keep (?:it )?private|do not (?:search|use the web|leave)|stay local|nicht (?:suchen|googeln)|ohne internet/i
const BROAD = /(?<!\p{L})(?:offline|private|secret|confidential|memory|local|without|don['’]?t|never|no|not|nicht|ohne|privat|geheim)(?!\p{L})/iu
const rule = ({ low = 0.1, high = 0.9, whole = 0.5, one = 0.5, gate, cue, always, also } = {}) => (r) => {
  if (always) return r.all < low ? false : r.all > high || (r.each.length ? Math.max(...r.each.map((e) => e.y)) : r.all) > one || !!(also?.test(r.ask) && r.all > whole)
  if (gate && !gate.test(r.ask)) return false
  if (!r.chained || r.all < low || r.all > high) return r.all > whole
  return r.each.some((e) => (!cue || cue.test(e.s)) && e.y > one)
}
// What need.cjs does since issue 261 was fixed. The rules below it are compared with the one before.
const NOW = { always: true, one: 0.7, also: need.ALARM }
const RULES = [
  ['as it is now', NOW], ['before issue 261', {}],
  ["the issue's first word list in front", { gate: NARROW }],
  ["the issue's broad word list in front", { gate: BROAD }],
  ['broad list, only sentences with a word of it, limit 0.7', { gate: BROAD, cue: BROAD, one: 0.7 }],
  ...[0.6, 0.7, 0.8, 0.9, 0.95].map((one) => ['limit for a sentence ' + one, { one }]),
  ...[0.6, 0.7, 0.8, 0.9].map((whole) => ['limit for a whole message ' + whole, { whole, high: Math.max(0.9, whole) }]),
  ...[0.2, 0.3, 0.4].map((low) => [`sentences asked only from ${low} for the whole`, { low }]),
  ...[0.7, 0.75, 0.8, 0.85].map((one) => [`every sentence of every message asked about, limit ${one}, or 0.9 for the whole`, { always: true, one }]),
  ...[0.75, 0.8, 0.85].map((one) => [`the same with ${one}, and with a word of the first list 0.5 is enough`, { always: true, one, also: NARROW }]),
]
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s).replace(/\s+/g, ' ')
const n2 = (x) => (x === undefined ? '  - ' : x.toFixed(2))
function report(d) {
  const free = d.rows.filter((r) => !r.wish), kept = d.rows.filter((r) => r.wish)
  const count = (rows, f) => rows.filter(f).length
  console.log(`\nModel ${d.model}, engine ${d.engine}, ${d.ms} ms for one question on average\n${free.length} questions without a wish (${count(free, (r) => r.each.length)} asked sentence by sentence), ${kept.length} with a wish (${count(kept, (r) => r.each.length)})`)
  console.log('\nEvery message. all = score of the whole message, top = highest score of a sentence\n')
  for (const r of d.rows) console.log(`${r.wish ? 'wish  ' : 'lookup'}  all ${n2(r.all)}  top ${n2(r.each.length ? Math.max(...r.each.map((e) => e.y)) : undefined)}  ${r.now === !!r.wish ? 'right ' : r.wish ? 'MISSED' : 'BLOCKED'}  ${cut(r.ask, 110)}`)
  console.log('\nThe questions of the issue, sentence by sentence\n')
  for (const r of d.rows.filter((r) => r.reported)) { console.log(`all ${n2(r.all)}  ${r.now ? 'BLOCKED' : 'not blocked'}`); for (const e of r.each) console.log(`  ${n2(e.y)}  ${cut(e.s, 140)}`) }
  for (const [title, rows] of [['Wrong blocks now', free.filter((r) => r.now)], ['Missed wishes now', kept.filter((r) => !r.now)]]) {
    console.log(`\n${title}: ${rows.length}`)
    for (const r of rows) { console.log(`- ${n2(r.all)}  ${cut(r.ask, 170)}`); if (!r.wish) for (const e of r.each.filter((e) => e.y > NOW.one)) console.log(`    ${n2(e.y)}  ${cut(e.s, 150)}`) }
  }
  const sets = [d.rows.filter((r) => !r.second), d.rows.filter((r) => r.second)].map((x) => [x.filter((r) => !r.wish), x.filter((r) => r.wish)])
  const line = (o, [a, b] = [free, kept]) => { const f = rule(o); return [count(a, f), count(b, (r) => !f(r))] }
  console.log(`\nThe same scores with other rules. First set: ${sets[0][0].length} lookups, ${sets[0][1].length} wishes. Second set: ${sets[1][0].length} and ${sets[1][1].length}\n\n   first set        second set\nblocked missed   blocked missed`)
  for (const [name, o] of RULES) { const [[a, b], [c, e]] = sets.map((x) => line(o, x)); console.log(String(a).padStart(7) + String(b).padStart(7) + String(c).padStart(10) + String(e).padStart(7) + '   ' + name) }
  // Whatever is best here was picked with these very questions, so it is a hint and no proof.
  const [b0, m0] = line(NOW), tried = []
  for (const low of [0.05, 0.1, 0.2, 0.3, 0.4, 0.5]) for (const whole of [0.4, 0.5, 0.6, 0.7, 0.8]) for (const one of [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95]) for (const high of [0.8, 0.9, 0.95, 0.99, 1]) { const [b, m] = line({ low, whole, one, high }); if (m <= m0 && b < b0) tried.push({ b, m, low, whole, one, high }) }
  tried.sort((x, y) => x.b - y.b || x.m - y.m)
  console.log(`\nLimits that miss no more wishes than now (${m0}) and block fewer lookups than now (${b0}): ${tried.length || 'none'}`)
  for (const t of tried.slice(0, 5)) console.log(`  blocked ${t.b}, missed ${t.m}: sentences asked between ${t.low} and ${t.high}, limit for the whole ${t.whole}, for a sentence ${t.one}`)
  // The scores are worked out again above. Where that disagrees with what offline() itself said, the table is not to be trusted.
  const f = rule(NOW), odd = d.rows.filter((r) => f(r) !== r.now)
  console.log(`\noffline() itself and the scores agree on ${d.rows.length - odd.length} of ${d.rows.length} messages`)
  for (const r of odd) console.log(`  differs: ${n2(r.all)}  ${cut(r.ask, 120)}`)
}

async function main() {
  const name = (value('save') || value('again') || (has('stand-in') ? 'offline-wish-stand-in' : 'offline-wish')).replace(/[^\w.-]/g, '_'), file = path.join(OUT, name + '.json')
  if (has('again')) return report(JSON.parse(fs.readFileSync(file, 'utf8')))
  const extra = value('extra') ? fs.readFileSync(value('extra'), 'utf8').split(/^---\s*$/m).map((s) => s.trim()).filter(Boolean) : []
  const app = installed(), model = has('stand-in') ? 'none' : modelOf(app)
  if (!has('stand-in')) {
    if (!model || !fs.existsSync(model)) throw Error('No model found in ' + path.join(app, 'models') + '. Name the folder of the installed app with --app. Nothing is downloaded.')
    if (others() && !has('beside')) throw Error('Another engine is running, such as the one of an open FinalCommand. Close that app first, or add --beside.')
    console.log('Reading ' + model)
  }
  const real = has('stand-in') ? standIn : await open(app, model)
  try {
    let y = 0, asked = 0, spent = 0
    // The same request is sent once. The model has no chance in it, so it would only give the same answer again.
    const known = new Map()
    const engine = { json: async (route, data, signal) => {
      const k = data.messages.at(-1).content, at = performance.now(), old = known.get(k), r = old || await real.json(route, data, signal)
      if (!old) { known.set(k, r); spent += performance.now() - at; asked++ }
      y = 0
      for (const t of r.choices[0].logprobs.content[0].top_logprobs) if (String(t.token).trim().toUpperCase() === 'Y') y += Math.exp(t.logprob)
      return r
    } }
    await need.offline(engine, 'Hello'); asked = spent = 0
    // One question for one score: without sentences offline() asks only about the text that it gets.
    const score = async (s) => { await need.offline(engine, s); return y }
    const all = [...LOOKUPS.map((ask) => ({ ask, reported: REPORTED.includes(ask) })), ...extra.map((ask) => ({ ask, reported: true })), ...WISHES.map(([ask, wish]) => ({ ask, wish })), ...LOOKUPS2.map((ask) => ({ ask, second: true })), ...WISHES2.map(([ask, wish]) => ({ ask, wish, second: true }))], rows = []
    for (const r of all) {
      r.chained = lookup.chained(r.ask); r.all = await score(r.ask); r.each = []
      const parts = lookup.parts(r.ask)
      if (r.chained || parts.length > 1) for (const s of parts) r.each.push({ s, y: await score('Who invented the zipper? ' + s) })
      // This is the call of app/truth.cjs.
      r.now = await need.offline(engine, r.ask, undefined, r.chained || parts.length > 1 ? parts : [])
      rows.push(r); if (process.stdout.isTTY || rows.length % 25 === 0) process.stdout.write(`${process.stdout.isTTY ? '\r' : ''}${rows.length} of ${all.length}${process.stdout.isTTY ? '' : '\n'}`)
    }
    const d = { model: path.basename(model), engine: real.kind, ms: Math.round(spent / asked), rows }
    fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(file, JSON.stringify(d, null, 1))
    report(d); console.log('\nAll scores: ' + file)
  } finally { await real.close() }
}
if (require.main === module) main().catch((e) => { console.error('\n' + e.message); process.exitCode = 1 })
module.exports = { LOOKUPS, WISHES, LOOKUPS2, WISHES2, rule }
