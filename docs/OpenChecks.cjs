'use strict'
// "Open Spotify": which requests count, what is found for a name, and that nothing said ever becomes part of a command.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-open-')), home = path.join(dir, 'home'), project = path.join(dir, 'project')
for (const d of ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Documents/Taxes, 2025']) fs.mkdirSync(path.join(home, d), { recursive: true })
fs.mkdirSync(project)
for (const f of ['index.html', 'notes.txt', 'setup.exe', 'run.bat', 'tool.ps1', 'link.lnk']) fs.writeFileSync(path.join(project, f), 'x')
const list = path.join(dir, 'start.json')
fs.writeFileSync(list, JSON.stringify([
  { n: 'Google Chrome', id: 'Chrome' }, { n: 'Spotify', id: 'SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify' }, { n: 'Visual Studio Code', id: 'Microsoft.VisualStudioCode' }, { n: 'VALORANT', id: 'riot\\valorant.exe' },
  { n: 'OBS Studio (64bit)', id: 'obs' }, { n: 'Uninstall OBS Studio', id: 'obs-un' }, { n: 'Steam', id: 'Valve.Steam' }, { n: 'Counter-Strike 2', id: 'steam://rungameid/730' }, { n: 'Word', id: 'word' }, { n: 'WordPad', id: 'wordpad' },
  { n: 'Adobe Photoshop 2025', id: 'ps25' }, { n: 'Adobe Photoshop 2026', id: 'ps26' }, { n: 'Command and Conquer', id: 'cnc' }, { n: 'Settings', id: 'windows.immersivecontrolpanel_cw5n1h2txyewy!microsoft.windows.immersivecontrolpanel' }, { n: 'Notepad', id: 'np' }, { n: 'Discord', id: 'com.squirrel.Discord.Discord' },
]))
process.env.FC_START_LIST = list
process.env.FC_PLACES = JSON.stringify({ Home: home, Desktop: path.join(home, 'Desktop'), Documents: path.join(home, 'Documents'), Downloads: path.join(home, 'Downloads'), Pictures: path.join(home, 'Pictures'), drives: ['C:'] })
const T = require('../app/open-thing.cjs'), pass = (t) => console.log('PASS ' + t)
;(async () => {
  for (const [text, name] of [
    ['Open Chrome', 'Chrome'], ['open spotify.', 'spotify'], ['Can you open up Chrome for me please?', 'Chrome'], ['Hey, could you please launch Discord', 'Discord'], ['Start Valorant.', 'Valorant'], ['go to youtube.com', 'youtube.com'], ['Pull up my downloads folder, please.', 'my downloads folder'],
    ['Open Spotify on my PC', 'Spotify'], ['Alfred, open Chrome and Spotify', 'Chrome and Spotify'], ['Open the calculator app', 'the calculator app'], ["I'd like you to open Steam", 'Steam'], ['Open YouTube in the browser', 'YouTube'],
  ]) assert.equal(T.wants(text)?.name, name, text)
  for (const text of ['Open it', 'open the file', 'Open a new issue', 'How do I open Chrome?', 'Do not open Chrome', 'The page does not open', 'Is Chrome open?', 'Write "open Chrome"', 'open your settings', 'Open source models are good', 'Open Chrome\nand then write a report', 'Can you open that?', 'Opening hours of the shop'])
    assert.ok(!T.wants(text) || !(await T.sure(text, { cwd: project })), text)
  pass('only a plain request to open something counts')
  // Windows writes its folders with the other slash.
  const slashes = (t) => t.replaceAll('\\', '/')
  const at = async (n) => { const x = await T.find(n, { cwd: project }); return x.none ? 'none' : x.several ? x.several.join('|') : `${x.kind}:${/^(?:folder|file)$/.test(x.kind) ? slashes(x.at.replace(home, '~').replace(project, '.')) : x.at}` }
  for (const [name, want] of [
    ['Chrome', 'program:Chrome'], ['google chrome', 'program:Chrome'], ['Valo rant', 'program:riot\\valorant.exe'], ['Spotfy', 'program:SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify'], ['VS Code', 'program:Microsoft.VisualStudioCode'], ['OBS', 'program:obs'], ['word', 'program:word'], ['microsoft word', 'program:word'],
    ['Photoshop', 'Adobe Photoshop 2025|Adobe Photoshop 2026'], ['Counter Strike 2', 'program:steam://rungameid/730'], ['the calculator app', 'exe:calc.exe'], ['YouTube', 'page:https://www.youtube.com/'], ['spotify website', 'page:https://open.spotify.com/'], ['youtube.com', 'page:https://youtube.com'], ['github dot com', 'page:https://github.com'],
    ['my downloads', 'folder:~/Downloads'], ['Documents folder', 'folder:~/Documents'], ['the project folder', 'folder:.'], ['index.html', 'file:./index.html'], ['Taxes, 2025', 'folder:~/Documents/Taxes, 2025'], ['Zorblax', 'none'], ['ab', 'none'], ['https://user:pw@evil.example/', 'none'], ['\\\\server\\share\\a.txt', 'none'], ['file:///etc/passwd', 'none'],
  ]) assert.equal(await at(name), want, name)
  pass('names lead to what is really there, also when they were heard a little wrong')
  const real = Object.getOwnPropertyDescriptor(process, 'platform')
  Object.defineProperty(process, 'platform', { value: 'win32' })
  try {
    const ran = [], start = (exe, args, exact) => ran.push([exe.split(/[\\/]/).at(-1), args.join(' ').replace(home, '~'), !!exact])
    const go = async (n) => { ran.length = 0; const r = await T.open(n, { cwd: project, start }); return { ...r, ran: [...ran] } }
    assert.deepEqual(await go('Spotify'), { opened: ['Spotify'], text: 'Opened Spotify.', ran: [['explorer.exe', '"shell:AppsFolder\\SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"', true]] })
    assert.deepEqual((await go('youtube.com/watch?v=a&b=c')).ran, [['rundll32.exe', 'url.dll,FileProtocolHandler https://youtube.com/watch?v=a&b=c', false]])
    assert.deepEqual((await go('Counter Strike 2')).ran, [['rundll32.exe', 'url.dll,FileProtocolHandler steam://rungameid/730', false]])
    assert.deepEqual((await go('Taxes, 2025')).ran.map(([exe, words, exact]) => [exe, slashes(words), exact]), [['explorer.exe', '"~/Documents/Taxes, 2025"', true]])
    assert.deepEqual((await go('Chrome and Spotify')).opened, ['Google Chrome', 'Spotify'])
    assert.deepEqual((await go('Command and Conquer')).opened, ['Command and Conquer'])
    const half = await go('Chrome and Zorblax')
    assert.deepEqual(half.opened, ['Google Chrome']); assert.match(half.text, /Opened Google Chrome\. Nothing called "Zorblax" was found/)
    for (const f of ['setup.exe', 'run.bat', 'tool.ps1', 'link.lnk']) { const r = await go(path.join(project, f)); assert.ok(r.error && !r.ran.length, f + ' is not started as a file') }
    for (const f of ['calc & del x', 'x" & calc "', 'chrome --load-extension=x', '$(calc.exe -x)', 'Chrome; calc']) assert.equal((await go(f)).ran.length, 0, f)
    assert.match((await go('photoshop')).error, /More than one thing fits .*2025, .*2026\. Which one/)
  } finally { Object.defineProperty(process, 'platform', real) }
  pass('programs, pages, folders and files start without a word of the request in a command')
  assert.equal(await T.sure('Open Chrome', { cwd: project }), 'Chrome')
  for (const t of ['Open Zorblax', 'Open photoshop', 'run index.html', 'open setup.exe', 'Open Chrome and search for cats']) assert.equal(await T.sure(t, { cwd: project }), null, t)
  assert.equal(T.said('{"opened":["Spotify"],"text":"Opened Spotify."}'), 'Opened Spotify.'); assert.equal(T.said('{"error":"x","text":"x"}'), ''); assert.equal(T.said('denied'), '')
  pass('without a clear match the model decides')
  // The question is decided by what the call does, and the tool fills in an action that is missing: a name alone means "open".
  const { needsReview } = require('../app/file-access.cjs'), { ideAction, desktopIde } = require('../app/dev-workbench.cjs')
  for (const args of [{ action: 'open', name: 'Spotify' }, { action: '', name: 'Spotify' }, { action: ' ', name: 'https://example.com/x' }, { name: 'Spotify' }, { action: 'Launch', name: 'Spotify' }, { action: 'run_it', name: 'Spotify' }]) {
    assert.equal(ideAction(args), 'open', JSON.stringify(args))
    assert.ok(needsReview({ name: 'desktop_ide', arguments: args }), 'opening something is asked for in Ask mode: ' + JSON.stringify(args))
  }
  for (const args of [{ action: 'open_terminal' }, { action: 'cmd' }, { action: 'explorer', file: 'notes.txt' }, { action: 'code' }, { action: 'something_new' }])
    assert.ok(needsReview({ name: 'desktop_ide', arguments: args }), 'a window that opens is asked for: ' + JSON.stringify(args))
  for (const args of [{ action: 'detect_ides' }, { action: '' }, {}, undefined, { action: ' LIST ' }, { action: 'detect_ides', name: 'Spotify' }]) {
    assert.ok(!needsReview({ name: 'desktop_ide', arguments: args }), 'a look at the editors is not asked for: ' + JSON.stringify(args))
    assert.ok(Array.isArray((await desktopIde(args, project)).installed), 'and it opens nothing: ' + JSON.stringify(args))
  }
  assert.deepEqual(require('../app/ask-words.cjs').words('desktop_ide', { action: '', name: 'Spotify' }), ['Open this?', 'Name: Spotify'])
  assert.deepEqual(require('../app/ask-words.cjs').words('desktop_ide', { action: 'open', name: 'Spotify' }), ['Open this?', 'Name: Spotify'])
  assert.ok(require('../app/web-way.cjs').forbids({ function: { name: 'desktop_ide', arguments: '{"action":"open","name":"https://bad.example/x"}' } }, ['Do not open https://bad.example/x']), 'a page that was ruled out stays closed')
  pass('it is asked for in Ask mode, and what was ruled out stays closed')
  // 413: for "do the job in the file itself and save it under the same name" the deck was opened in PowerPoint first. That locked it, and the change could not be saved.
  const access = require('../app/file-access.cjs'), wish = require('../app/wish.cjs'), chat = { session: { id: 'open-checks', header: { cwd: project } } }, before = [process.env.FINALCOMMAND_KEY, process.env.DSH_HOME]
  process.env.FINALCOMMAND_KEY = 'test-stub'; process.env.DSH_HOME = path.join(dir, 'engine')
  for (const f of ['meeting-cards.pptx', 'budget.xlsx', 'data.csv']) fs.writeFileSync(path.join(project, f), 'x')
  const gate = (name, args) => access.gate({ get: () => ({ current: () => 'full-files' }) }, { name, arguments: args, agent: chat }, { kind: 'allow' }), opens = (name) => gate('desktop_ide', { action: 'open', name })
  const brief = 'meeting-cards.pptx is in my folder. Do the job below in the file itself and save it under the same name.\n\nWrite the agreed line in the "Confirmed at meeting" box on all five cards.\n\n1. The working slide is marked hidden so the\n   meeting show skips it, but you can still open and read it in normal edit view.\n   Leave that slide hidden.\n2. Click the grey cover sheet and delete the WHOLE shape to read the rows.'
  for (const ask of [brief, 'Update the budget: list the open items on a new sheet', 'Fill in the totals, you can open the file to see where they go', 'Replace 2025 with 2026 everywhere. The file is open to everyone in the team.', 'Put the opening hours into the deck, start with the first slide']) {
    wish.save(process.env.DSH_HOME, 'open-checks', ask)
    for (const now of [opens('meeting-cards.pptx'), opens('"budget.xlsx"'), opens(path.join(project, 'data.csv')), gate('desktop_ide', { action: 'open', file: 'budget.xlsx' }), gate('pwsh', { command: 'Start-Process "meeting-cards.pptx"' }), gate('pwsh', { command: 'cd .; Invoke-Item budget.xlsx' })])
      assert.ok(now.kind === 'deny' && /^Nothing was opened\. The request is a change to (?:meeting-cards\.pptx|budget\.xlsx|data\.csv), .*locks it/.test(now.reason), ask + JSON.stringify(now))
    // What cannot be locked that way is not touched: a program, a picture, a file that is not there, and a step that opens nothing.
    for (const name of ['PowerPoint', 'index.html', 'other.xlsx', 'https://example.com/a.xlsx']) assert.equal(opens(name).kind, 'allow', name)
    assert.equal(gate('pwsh', { command: 'Get-Item budget.xlsx | Select-Object Length' }).kind, 'allow')
  }
  for (const ask of ['open meeting-cards.pptx', 'open budget.xlsx in Excel', 'edit budget.xlsx and then open it in Excel', 'change the title and show me the file when done', 'Fill in the totals. Open it when you are done.', 'Update the deck and bring it up on my screen', 'can you open budget.xlsx and change B2 to 5?', 'open budget.xlsx so I can edit it', 'I want to edit budget.xlsx', 'Save the changes, please open the finished file after that', 'Ändere den Titel und öffne die Datei', 'yes', 'what is in the budget?']) {
    wish.save(process.env.DSH_HOME, 'open-checks', ask)
    for (const name of ['meeting-cards.pptx', 'budget.xlsx']) assert.equal(opens(name).kind, 'allow', ask)
  }
  for (const [i, k] of ['FINALCOMMAND_KEY', 'DSH_HOME'].entries()) if (before[i] === undefined) delete process.env[k]; else process.env[k] = before[i]
  pass('a file that is to be changed is not opened in a program that locks it, unless the person wants to see it')
  fs.rmSync(dir, { recursive: true, force: true })
})().catch((e) => { console.error(e); process.exit(1) })
