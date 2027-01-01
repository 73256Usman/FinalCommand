'use strict'
// An answer names a file, and no path of this PC stands in it, unless the person asked for one. What is left still opens.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { guard } = require('../app/short-paths.cjs')
const project = 'G:\\Apps\\Final Command\\workspace\\Projects\\Office', home = 'G:\\Apps\\Final Command\\data\\harness'
const sha = '92f965c4'.repeat(8), store = `${home}\\attachments\\v1\\files\\92\\${sha}\\`
async function shown(answer, { ask = 'due?', size = 400, root = project, before = [] } = {}) {
  const packets = []
  for (let i = 0; i < answer.length; i += size) packets.push('data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content: answer.slice(i, i + size) }, finish_reason: null }] }) + '\n\n')
  packets.push('data: ' + JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\n', 'data: [DONE]\n\n')
  let raw = ''
  for await (const c of guard((async function* () { yield* packets })(), [...before, { role: 'user', content: ask }], root, home)) raw += c
  return [...raw.matchAll(/^data: (\{.*)$/gm)].map((m) => JSON.parse(m[1]).choices[0].delta.content || '').join('')
}
const all = async (list, more) => { for (const [answer, want = answer] of list) for (const size of [1, 3, 7, 400]) assert.equal(await shown(answer, { size, ...more }), want, `in pieces of ${size}`) }
const slashed = project.replaceAll('\\', '/')

test('A file of the project is linked and named without its folders', () => all([
  [`Done: [march_close.xlsx](file://${project}\\march_close.xlsx).`, 'Done: [march_close.xlsx](<march_close.xlsx>).'],
  [`[fill-log.xlsx](<${project}\\fill-log.xlsx>) is ready.\nIt has 3 sheets.`, '[fill-log.xlsx](<fill-log.xlsx>) is ready.\nIt has 3 sheets.'],
  [`[a](file:///${slashed.replaceAll(' ', '%20')}/out/plan%201.xlsx)`, '[a](<out/plan%201.xlsx>)'],
  [`[the plan](<${project}\\out\\plan (1).xlsx#L4>) and [b](${slashed}/b.md "B")`, '[the plan](<out/plan (1).xlsx#L4>) and [b](<b.md> "B")'],
  [`[${project}\\a.txt](<${project}\\a.txt>)`, '[a.txt](<a.txt>)'],
  [`![Sales](<${project}\\sales.png>)`, '![Sales](<sales.png>)'],
  [`See <file://${project.replace('Final Command', 'Final%20Command')}\\lab_photo.png>.`, 'See [lab_photo.png](<lab_photo.png>).'],
  [`Changed <${project}\\spring plan.pptx> for you.`, 'Changed [spring plan.pptx](<spring plan.pptx>) for you.'],
  [`I saved \`${slashed}/54675.xlsx\` and \`${project.toLowerCase()}\\sub\\b.csv\`.`, 'I saved `54675.xlsx` and `sub/b.csv`.'],
  [`Saved as ${project}\\54675.xlsx, and "${project.replaceAll('\\', '\\\\')}\\\\b.csv" too.`, 'Saved as 54675.xlsx, and "b.csv" too.'],
  [`| File |\n| --- |\n| **${project}\\a.csv** |`, '| File |\n| --- |\n| **a.csv** |'],
  [`Everything is in ${project}.`, 'Everything is in Office.'], [`It is in \`${project}\\\` now.`, 'It is in `./` now.'.replace('./', 'Office')],
  [`All of ${project}\\*.xlsx and **${project}\\**`, 'All of *.xlsx and **Office**'],
  [`[plan][1]\n\n[1]: <${project}\\plan.md>`, '[plan][1]\n\n[1]: <plan.md>'],
]))

test('An uploaded file is only called by its name, in a form that the page can open', () => all([
  [`Due on 4 May, see [water_bill.pdf](<${store}water_bill.pdf>).`, 'Due on 4 May, see `water_bill.pdf`.'],
  [`[water_bill.pdf](file://${store}water_bill.pdf)`, '`water_bill.pdf`'],
  [`**[my bill](<${store.replaceAll('\\', '/')}water bill.pdf:12>)**`, '**my bill (`water bill.pdf`)**'],
  [`Source: ${store}airline_wiki.md`, 'Source: airline_wiki.md'], [`Source: \`${store}airline_wiki.md\`, page 2`, 'Source: `airline_wiki.md`, page 2'],
  [`<file:///${store}a.md>`, '`a.md`'], [`![Chart](<${store}chart.png>)`],
]))

// With the two functions that the chat page itself uses for a click on a link.
test('A shortened link opens the same file as before', async () => {
  const page = (name) => fs.readFileSync(path.join(__dirname, '../runtime/harness/node_modules/@deepseek-ai', name, 'lib/client.js'), 'utf8'), cut = (s, from, to) => s.slice(s.indexOf('function ' + from + '('), s.indexOf(to, s.indexOf('function ' + from + '(')))
  const parse = new Function(cut(page('dsh-client-ui-primitives'), 'isExplicitFilePath', 'const MarkdownDelegateContext') + ';return parseFileLink')()
  const place = new Function(cut(page('dsh-client-ui-chat'), 'isWindowsStylePath', 'function fileAddressFor') + ';return resolveWorkspacePath')()
  const opens = (link) => { const f = parse(/\(<?(.*?)>?\)$/.exec(link)[1]); return [path.win32.normalize(place(project, f.path)), f.line] }
  for (const file of ['march_close.xlsx', 'out\\plan (1).xlsx', 'out/a b.md:12', 'notes.md#L4', '100%25.txt', '_x\\_y.csv'])
    for (const before of [`[x](<${project}\\${file}>)`, `[x](<file:///${slashed}/${file}>)`]) {
      const after = await shown(before)
      assert.ok(!after.includes('Final'), after)
      assert.deepEqual(opens(after), opens(before), before)
    }
})

test('The mark under a file name can be seen in light and in dark', () => {
  const rules = fs.readFileSync(path.join(__dirname, '../app/workspace.css'), 'utf8').match(/::highlight\(fc-file(?:-on)?\) \{[^}]*\}/g)
  assert.equal(rules.length, 2)
  for (const rule of rules) assert.match(rule, /underline 1px currentcolor/), assert.doesNotMatch(rule, /--c-white/)
})

test('Everything else stays word for word', () => all([
  ['```powershell\ncd "' + project + '"\npython ' + project + '\\x.py\n```\nThen look.'], ['~~~\n' + project + '\\a.txt\n~~~'],
  [`Run \`python "${project}\\x.py" --all\` or \`${project}\\x.exe C:\\a\` once.`],
  [`The other one is ${project} 2\\plan.xlsx, and [this](<${project}-old\\a.txt>) is older.`], [`Look in ${project}.bak for it.`],
  ['It lies in C:\\Users\\Ana\\Downloads\\a.pdf and [here](<C:\\Users\\Ana\\Documents\\b.docx>).'], [`[log](<${home}\\logs\\a.log>)`],
  ['Ratio a/b, 3 < 4, [1], [x] and `code`, see [the site](https://example.com/G:/a.html) at 10:30.\n- [ ] open\n- [x](y) done!'], ['An open ` and an open [ bracket'],
  [`https://example.com/?f=${slashed}/a.txt`], ['你好，文件在这里。'],
]))

test('Whoever asks for a path gets it', async () => {
  const answer = `It is \`${project}\\plan.xlsx\`.`, short = 'It is `plan.xlsx`.'
  for (const ask of ['give me the full path of it', 'What is the absolute path?', 'where did you save it?', 'Where is plan.xlsx?', 'which folder is it in', 'where can I find it', 'where do I find the report', 'show me the filepath', 'whats the file location?', 'where can i open it', 'where does it live on my pc', 'Where are the files stored', `what is in ${project}\\plan.xlsx?`])
    assert.equal(await shown(answer, { ask }), answer, ask)
  for (const ask of ['due?', 'make me a budget', 'where was Ada Lovelace born?', 'when is it due and where do I pay', 'name the file, no full paths please', "don't show me the path", 'in spring_plan.pptx change the budget to 52,500 dollars, leave everything else'])
    assert.equal(await shown(answer, { ask }), short, ask)
  const before = [{ role: 'user', content: 'Always give me full paths.' }, { role: 'assistant', content: 'OK' }]
  assert.equal(await shown(answer, { ask: 'and the plan?', before }), answer)
  assert.equal(await shown(answer, { ask: 'Without the path please.', before }), short)
  // What the app quotes from an attached file is no wish of the person.
  assert.equal(await shown(answer, { ask: 'Newly attached files. Read 1 of 1 as text.\n{"text":"what is the full path"}\nEnd of quoted data.\ndue?' }), short)
})

// 412: a model that loses a folder on the way writes a link that leads nowhere.
// The name of a Windows user can hold brackets, as in C:\Users\ana(pc), also only one of them.
for (const name of ['fc-stray-', 'ana(pc)-', 'a (b-', "it's [1]-"]) test('A path with a wrong folder in it leads to the file of the project: ' + name, async () => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), name))), app = path.join(dir, 'Final Command'), root = path.join(app, 'workspace', 'Projects', 'Office 3')
  const put = (...p) => { const f = path.join(...p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x') }, s = path.sep, work = app + s + 'workspace' + s
  // A link with one bracket too many is no link yet, and becomes one when its path is cut. It leads to the same file without the signs around it.
  const to = (f) => (name.includes('(') && !name.includes(')') ? f : `<${f}>`)
  try {
    put(root, 'clean.csv'); put(root, 'march close.xlsx'); put(root, 'out', 'plan.pdf'); put(root, 'a', 'twice.md'); put(root, 'b', 'twice.md'); put(app, 'workspace', 'Projects', 'Office 2', 'clean.csv')
    await all([
      [`[clean.csv](file://${work}Projects%203${s}clean.csv)`, `[clean.csv](${to('clean.csv')})`], [`[clean.csv](<${work}Projects${s}%20Office%203${s}clean.csv>)`, '[clean.csv](<clean.csv>)'],
      [`- [Close](file:///${work}Office 3${s}march%20close.xlsx "x") is done.`, `- [Close](${to('march%20close.xlsx')} "x") is done.`], [`[the plan](<${work}Projects 3${s}out${s}plan.pdf#page=2>)`, '[the plan](<out/plan.pdf#page=2>)'],
      [`[plan.pdf](<${app}${s}Projects${s}plan.pdf>)`, '[plan.pdf](<out/plan.pdf>)'], [`I saved \`${work}Projects 3${s}clean.csv\` for you.`, 'I saved `clean.csv` for you.'],
      [`Saved as ${work}Projects 3${s}march close.xlsx, and ${work}Projects 3${s}clean.csv too.`, 'Saved as march close.xlsx, and clean.csv too.'],
      [`It is ${work}Projects 3${s}clean.csv. Open it in Excel, or read.me first.`, 'It is clean.csv. Open it in Excel, or read.me first.'],
      // Another project with a file of that name, a name that is there twice, one that is nowhere, and a place outside.
      [`[clean.csv](<${work}Projects${s}Office 2${s}clean.csv>)`], [`[twice](<${work}Projects 3${s}twice.md>)`], [`[no](<${work}Projects 3${s}no.csv>)`], [`[c](<${dir}${s}Elsewhere${s}clean.csv>)`], ['```\n' + work + `Projects 3${s}clean.csv\n` + '```'],
    ], { root })
    const asked = `[clean.csv](<${work}Projects 3${s}clean.csv>)`
    assert.equal(await shown(asked, { root, ask: 'give me the full path of it' }), asked)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('A project in a folder with brackets in its name is cut like any other', async () => {
  for (const top of ['C:\\Users\\ana(pc)\\Documents', 'D:\\a (b', 'D:\\it\'s [new]!']) {
    const root = top + '\\Office', to = top.includes('(') && !top.includes(')') ? 'a.md' : '<a.md>', coded = root.replaceAll('\\', '/').replaceAll(' ', '%20')
    await all([[`[a.md](<${root}\\a.md>)`, '[a.md](<a.md>)'], [`[a.md](file:///${coded}/a.md)`, `[a.md](${to})`], [`[a.md](file:///${coded.replaceAll('(', '%28').replaceAll(')', '%29')}/a.md)`, '[a.md](<a.md>)'], [`I saved ${root}\\a.md for you.`, 'I saved a.md for you.']], { root })
  }
})

test('Without a project only the uploads are cut, and a drive is no project', async () => {
  for (const root of ['', 'G:\\']) assert.equal(await shown(`[a](<${store}a.md>) G:\\b\\c.txt`, { root }), 'a (`a.md`) G:\\b\\c.txt')
})

test('The name of an uploaded file opens its stored copy', async () => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-short-'))), at = (...p) => path.join(dir, ...p), put = (f, s, when) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); if (when) fs.utimesSync(f, when, when); return f }
  try {
    const { named } = require('../app/file-names.cjs'), sid = 'session-0123456789abcdef0123', work = at('work'), refs = ['a', 'b'].map((x) => ({ attachmentId: 'sha256:' + x.repeat(64), name: 'Bill.pdf', bytes: 1 }))
    const [old, now] = refs.map((r) => put(at('home', 'attachments', 'v1', 'files', r.attachmentId.slice(7, 9), r.attachmentId.slice(7), r.name), 'x', 2000))
    const rows = refs.map((attachment) => ({ type: 'user/message', data: { content: [{ type: 'text', text: 'due?' }, { type: 'file', attachment }] } }))
    put(at('home', 'sessions', 'g', sid, 'session.v1.jsonl.zstd'), require('node:zlib').zstdCompressSync(rows.map((r) => JSON.stringify(r)).join('\n') + '\n'))
    put(path.join(work, 'plan.md'), 'x')
    assert.deepEqual(await named(work, ['bill.pdf', 'plan.md', 'no.pdf', 'x/bill.pdf'], at('home'), sid), { 'plan.md': path.join(work, 'plan.md'), 'bill.pdf': now })
    assert.notEqual(old, now)
    assert.deepEqual(await named(work, ['bill.pdf'], at('home'), 'session-ffffffffffffffffffff'), {}, 'another chat does not have it')
    const copy = put(path.join(work, 'Bill.pdf'), 'x', 1000)
    assert.equal((await named(work, ['Bill.pdf'], at('home'), sid))['Bill.pdf'], now, 'the upload is newer')
    fs.utimesSync(copy, 3000, 3000)
    assert.equal((await named(work, ['Bill.pdf'], at('home'), sid))['Bill.pdf'], copy, 'the copy was changed after it')
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
