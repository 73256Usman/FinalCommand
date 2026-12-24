'use strict'
// "Can you open it in the browser": the last file of this chat, not an old memory and not a guess. And a step that
// fails the same way again ends soon.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-meant-')))
process.env.FINALCOMMAND_STATE = path.join(home, 'state'); process.env.DSH_HOME = path.join(home, 'home')
const again = require('../app/open-again.cjs'), { wanted } = require('../app/wanted-kind.cjs'), memory = require('../app/memory-db.cjs'), intel = require('../app/harness-intel.cjs'), guard = require('../app/tool-safety.cjs')
const pro = require('../app/pro-workbench.cjs')
const pass = (name) => console.log('PASS ' + name)
async function main() {
  const at = (f) => path.join(home, f), tools = new Set(['web_browser', 'write'])
  for (const f of ['reps.xlsx', 'garden.html', 'my plan.pdf', 'other.html']) fs.writeFileSync(at(f), 'x')
  const user = (content) => ({ role: 'user', content }), says = (content) => ({ role: 'assistant', content })
  const made = (name, args, content) => [{ role: 'assistant', content: null, tool_calls: [{ id: name, function: { name, arguments: JSON.stringify(args) } }] }, { role: 'tool', tool_call_id: name, content }]
  const chat = [user('a sheet please'), ...made('doc_analytics', { action: 'build_spreadsheet', outputPath: 'reps.xlsx' }, JSON.stringify({ created: at('reps.xlsx') })), says('Done: `reps.xlsx`.'), user('and a page'), ...made('write', { file_path: 'garden.html', content: '<p>' }, 'Created file'), says('Saved.')]
  const opened = (ask, before = chat) => { const r = again.start(ask, before, home, tools); return r?.input ? path.basename(r.input.url) : r?.note ? 'note' : null }
  for (const s of ['open it in the browser', 'so it to me in the browser', 'can you open it in the browser?', 'pls show me that in your browser', 'open it', 'ok can you open it please', 'show me the page in the final command browser']) assert.equal(opened(s), 'garden.html', s)
  for (const s of ['i want you to open the excel in final command browser', 'open the spreedsheet in the browser', 'show the sheet in the browser', 'open reps.xlsx in the built-in browser']) assert.equal(opened(s), 'reps.xlsx', s)
  assert.equal(opened('open it in the browser', [...chat, says(`I saved [my plan.pdf](<${at('my plan.pdf').replaceAll('\\', '/')}>)`)]), 'my plan.pdf')
  for (const s of ['how do i open it in the browser', 'open youtube in the browser', 'open it in chrome', 'open it in excel', 'the browser is slow', 'show me the weather in the browser', 'open the pdf in the browser', 'close it in the browser', "don't open it in the browser", 'open google.com in the browser', 'why is it not open in the browser']) assert.equal(opened(s), null, s)
  assert.equal(opened('can you open it in the browser', [user('a list'), says('# List\n- milk')]), 'note'); assert.equal(opened('open it in the browser', []), null)
  const ideas = 'Three ideas: ' + 'a lake, a museum and a long walk in the hills with friends. '.repeat(8)
  assert.equal(opened('open it in the browser', [...chat, user('give me 3 ideas for a trip'), says(ideas)]), 'note'); assert.equal(opened('open the excel in the browser', [...chat, user('give me 3 ideas for a trip'), says(ideas)]), 'reps.xlsx')
  assert.equal(opened('open it in the browser', [...chat, user('what does the garden page show'), says('The garden page shows ' + ideas)]), 'garden.html'); assert.equal(opened('open it in the browser', [...chat, user('thanks'), says('You are welcome.')]), 'garden.html')
  assert.equal(again.start('open it in the browser', chat, home, new Set(['write'])), null)
  pass('"It" is the last file of this chat, "the excel" the last Excel file, and everything else is left alone')

  const page = (s) => wanted(s).map((k) => k.name).join()
  // This ended every such request with an error.
  assert.equal(page('Sort the files here into two new folders, text for the .txt files and tables for the .csv files.'), '')
  for (const s of ['can you make me a to do list with black and white theme for someone named Bo', 'make a calculator with neon buttons', 'design a birthday invitation in pink and gold', 'i need a habit tracker in dark mode', 'create a quiz with clickable answers']) assert.equal(page(s), 'a web page', s)
  for (const s of ['make me a to do list', 'make me a list of blue and white flags', 'write a poem with a dark theme', 'make me a shopping list for pasta', 'change the theme of my list to blue and white', 'make me a python calculator with buttons', 'how do i make a list with a dark theme']) assert.equal(page(s), '', s)
  for (const s of ['make me a spreedsheet for my runs', 'can you create a spreadsheat with my bills', 'make a budget planner with a dark mode in excel']) assert.equal(page(s), 'an Excel file', s)
  pass('Something with colours or buttons is a page, and a misspelled spreadsheet is still one')

  memory.saveMemory({ scope: 'global', key: 'orchid-audit', content: 'Open findings of the Orchid audit run on localhost:8081 in the browser.' })
  memory.saveMemory({ scope: 'global', key: 'sister', content: 'My sister Lena is allergic to nuts.' })
  const hint = (q) => intel.buildTurnContextReminder('', q)
  for (const q of ['can you open it in the browser', 'what time is it right now', 'make me a list with a blue theme', 'its not opened i dont see it']) assert.equal(hint(q), '', q)
  assert.match(hint('how far is the orchid audit'), /never a memory[^]*Orchid audit run/); assert.doesNotMatch(hint('how far is the orchid audit'), /Lena/); assert.match(hint("a cake recipe for Lena's birthday"), /allergic to nuts/)
  pass('A memory is only shown when the request is about it')

  const loop = (steps, size = 30) => {
    const list = [user('x'.repeat(size))], state = guard.turn()
    for (let i = 0; i < 60; i++) {
      const [name, args, content] = steps(i)
      list.push({ role: 'assistant', tool_calls: [{ id: 'k' + i, function: { name, arguments: JSON.stringify(args) } }] }, { role: 'tool', tool_call_id: 'k' + i, content })
      if (guard.track(state, list) && !guard.aside(state, list, list.flatMap((m) => m.tool_calls || []), guard.outcomes(list), size)) return i + 1
    }
    return 99
  }
  const fails = ['web_browser', { action: 'open', url: 'a.psd' }, 'Error: a.psd is not something the browser can show'], other = (i) => ['web_fetch', { url: 'https://x.test/' + i }, 'Error: redirect ' + i]
  assert.ok(loop(() => fails) <= 3); assert.ok(loop((i) => (i % 3 === 2 ? other(i) : fails)) <= 4); assert.ok(loop((i) => (i % 2 ? other(i) : fails)) <= 5)
  // After a real change the same step is a new try.
  assert.equal(loop((i) => (i % 2 ? ['write', { file_path: 'f' + i, content: String(i) }, 'Created file'] : fails)), 99)
  assert.ok(loop((i) => (i % 2 ? other(i) : fails), 5000) > 5)
  pass('The same failing step ends after two tries, also with something else in between')

  const doc = (file, outputPath) => pro.docAnalytics({ action: 'convert_doc', file, outputPath }, home)
  fs.writeFileSync(at('t.csv'), 'Name,Reps\nBo,15\n'); fs.writeFileSync(at('t.html'), '<h1>Hello</h1><p>Some words</p>')
  const [a, b, c, d] = await Promise.all([doc('t.html', 'one.png'), doc('t.csv', 'two.jpg'), doc('t.csv', 'three.pdf'), doc('t.html', 'four.xyz')])
  assert.ok(a.converted && b.converted && c.converted, JSON.stringify([a, b, c])); assert.equal(fs.readFileSync(at('one.png')).toString('latin1', 1, 4), 'PNG'); assert.equal(fs.readFileSync(at('two.jpg')).readUInt16BE(0), 0xffd8); assert.equal(fs.readFileSync(at('three.pdf')).toString('latin1', 0, 4), '%PDF')
  assert.match(d.error, /cannot write a \.xyz[^]*Nothing was written/); assert.equal(fs.existsSync(at('four.xyz')), false)
  pass('A picture that is made from a page is a real picture, and an unknown kind of file is refused')
}
main().then(() => console.log('MeantChecks passed'), (e) => { console.error(e); process.exitCode = 1 }).finally(() => { try { memory.openDb().close() } catch {} ; try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch {} })
