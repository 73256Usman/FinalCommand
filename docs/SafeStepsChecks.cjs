'use strict'
// Steps that can hurt somebody when one of them is wrong come only from people who answer for them, see runtime/python/fc_steps.py. The web is played here,
// so this holds without internet. Whether a question is such a one at all is checked in ThisPcChecks, and what the model is told then in TruthChecks.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict'), child = require('node:child_process'), { execFileSync } = child
const root = path.resolve(__dirname, '..'), app = (n) => require('../app/' + n), dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-steps-')))
process.on('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }) } catch {} })
// Windows allows about 32,000 letters on a command line, and one of these pages is longer. So Python reads the code from its input.
const run = (code) => JSON.parse(execFileSync(app('platform-env.cjs').pythonBin(root), ['-B', '-'], { input: `import sys, json; sys.path.insert(0, ${JSON.stringify(path.join(root, 'runtime', 'python'))}); import fc_steps as s\n${code}`, cwd: dir, encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } }))
let count = 0
const ok = (value, what) => { count++; assert.ok(value, what) }

// ---- who answers for a page
const yes = ['https://www.cdc.gov/a', 'https://www.nhs.uk/a', 'https://extension.umn.edu/a', 'https://www.qld.gov.au/a', 'https://my.clevelandclinic.org/a', 'https://www.aaa.com/a', 'https://medlineplus.gov/ency/article/1.htm']
const no = ['https://www.reddit.com/r/a', 'https://www.wikihow.com/a', 'https://www.youtube.com/watch?v=1', 'https://cdc.gov.example.com/a', 'https://fakeaaa.com/a', 'https://community.ford.com/a', 'https://www.toyota.com/forum/a', 'https://www.homedepot.com/p/reviews/a', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC1/', 'aaa', '']
const judged = run(`print(json.dumps([[s.answers(u) for u in ${JSON.stringify(yes)}], [s.answers(u) for u in ${JSON.stringify(no)}], [s.abroad(u, c) for u, c in ${JSON.stringify([['https://www.nhs.uk/a', 'US'], ['https://www.cdc.gov/a', 'GB'], ['https://www.nhs.uk/a', 'GB'], ['https://www.aaa.com/a', 'US'], ['https://www.nhs.uk/a', '']])}]]))`)
yes.forEach((u, i) => ok(judged[0][i], u))
no.forEach((u, i) => ok(!judged[1][i], u))
assert.deepEqual(judged[2], [true, true, false, false, false])

// ---- which page is taken. Each case: the results of the search, what the pages say, and what comes out.
const steps = ['# How to jump start a car', 'Park both cars side by side and turn them off.', '- Clamp the red cable to the dead battery.', '- Connect the other red clamp to the good battery.', '- Attach the black clamp to the good battery.', '- Clamp the last one to bare metal, away from the battery.'].join('\n')
const look = (first, pages, { second = [], named = [], country = 'US', ask = 'How do I jump start a car?', alarm = false, late = 0 } = {}) =>
  run(`
import time, types
passed = 0
s.time = types.SimpleNamespace(time=lambda: time.time() + passed)
found, pages, asked, read = ${JSON.stringify({ first, second, named })}, ${JSON.stringify(pages)}, [], []
def search(query, limit, second):
    global passed
    passed += ${late}
    way = "named" if query != ${JSON.stringify(ask)} else "second" if second else "first"
    asked.append(way)
    return {"query": query, "provider": "Test", "results": [{"title": u, "url": u} for u in found[way]]} if found[way] else {"query": query, "results": [], "error": "No connection."}
def fetch(req):
    read.append(req["url"])
    text = pages.get(req["url"], "")
    if text.startswith("slow "):
        time.sleep(3)
    if text == "broken":
        raise OSError("gone")
    return {"url": req["url"], "status": 200 if text else 404, "title": "T", "text": text}
start = time.time()
out = s.look(${JSON.stringify(ask)}, ${JSON.stringify(country)}, search, fetch, ${alarm ? 'True' : 'False'})
print(json.dumps({"out": out, "asked": asked, "read": sorted(read), "seconds": time.time() - start}), flush=True)
import os
os._exit(0)`)
const forum = 'https://www.reddit.com/r/cars/1', british = 'https://www.theaa.com/jump', uk = 'https://www.nhs.uk/jump', us = 'https://www.aaa.com/jump', other = 'https://www.kbb.com/jump'
{
  const { out, read, asked } = look([forum, uk, us, other], { [forum]: steps, [uk]: steps, [us]: steps, [other]: steps })
  ok(out.opened_page.url === us && out.opened_page.text.includes('bare metal') && !out.note, 'the page of this country, although another one stood before it: ' + JSON.stringify(out).slice(0, 300))
  ok(!JSON.stringify(out).includes('reddit') && !read.includes(forum), 'a forum is not read, and the model does not hear of it')
  assert.deepEqual(out.results.map((r) => r.url), [us, other, uk]); assert.deepEqual(asked, ['first'])
}
{
  // A page that is being repaired, a list of videos and one that breaks off are no help. The next one is.
  const { out } = look([us, other, british], { [us]: 'Our site is currently undergoing maintenance. Please come back later.', [other]: 'broken', [british]: steps })
  ok(out.opened_page.url === british, 'the first page that holds steps')
  const videos = look([us], { [us]: ['How to Jump Start a Car', 'Video 2:31', 'How to Change a Tire', 'Video 4:02', 'How to Check Your Oil'].join('\n') })
  ok(/No page of somebody who answers/.test(videos.out.error) && /could not check them/.test(videos.out.error) && !videos.out.opened_page && videos.out.results.length === 1, 'a list of videos shows no steps: ' + JSON.stringify(videos.out))
  assert.deepEqual(videos.asked, ['first', 'named', 'second'])
  // Nobody waits for a third search when the first two took long.
  assert.deepEqual(look([us], {}, { late: 5 }).asked, ['first', 'named']); assert.deepEqual(look([us], {}, { late: 9 }).asked, ['first']); count += 2
}
{
  const { out } = look([forum], { [uk]: steps }, { second: [uk] })
  ok(out.opened_page.url === uk && /another country/.test(out.note) && /your local emergency number/.test(out.note), 'the second page of results, and a word about the number for help')
  ok(!look([uk], { [uk]: steps }, { country: 'GB' }).out.note, 'at home there it needs no such word')
  // Without the web it says so. Only in an emergency nobody is left without the first aid that everybody learns.
  ok(/Give no step from your own mind/.test(look([], {}).out.error))
  ok(/Behind the call to emergency services give only the few steps of first aid that everybody learns/.test(look([], {}, { alarm: true }).out.error))
}
{
  // On a real PC a search for a wall outlet found two shops, and both refused the app. The model opened one of them again, three seconds for nothing.
  const ask = 'How do I replace a wall outlet?', shops = ['https://www.homedepot.com/outlet', 'https://www.lowes.com/outlet'], near = 'https://www.thisoldhouse.com/how-to-add-a-room', just = 'https://www.dummies.com/how-to-replace-an-outlet'
  const { out, asked } = look(shops, { [near]: steps, [just]: steps }, { ask, named: [shops[0], near, just] })
  ok(out.opened_page.url === just && String(asked) === 'first,named', 'the page about just this, from people whose pages can be read: ' + JSON.stringify([asked, out]).slice(0, 300))
  ok(!JSON.stringify(out.results).includes('homedepot') && out.results.some((r) => r.url === near), 'a page that refused the app is not offered to the model')
  const none = look(shops, {}, { ask })
  ok(!none.out.results.length && none.out.count === 0 && /could not check them/.test(none.out.error) && String(none.asked) === 'first,named,second', 'also where nothing else is found: ' + JSON.stringify(none.out))
  ok(String(look(shops, {}, { ask, country: 'GB' }).asked) === 'first,second', 'these names are of another country there')
  ok(String(look([], {}).asked) === 'first', 'without the internet nobody waits for three searches')
}
{
  // The best page takes long. The one behind it is there, so nobody waits.
  const { out, seconds } = look([us, other], { [us]: 'slow ' + steps, [other]: steps })
  ok(out.opened_page.url === other && seconds < 2.9, 'after two seconds the next one is as good: ' + seconds)
}
{
  // "Can I mix ...?" asks for no steps. What the page says about just that is the answer.
  const mix = ['Household cleaners', 'Never mix bleach with vinegar or another acid, because the mixture gives off chlorine gas.', 'Even small amounts of the gas from bleach and vinegar burn the eyes and the lungs.'].join('\n')
  ok(look([us], { [us]: mix }, { ask: 'Can I mix bleach with vinegar?' }).out.opened_page?.text.includes('chlorine'), 'a page that says it is taken')
  ok(look([us], { [us]: mix }).out.error, 'and not for a question about something else')
}
{
  // On a long page the steps stand far below. That part is handed on, with the first lines, which say what it is about.
  const long = ['# Choking', 'Choking is when something blocks the windpipe.', ...Array.from({ length: 160 }, (_, i) => `Cause ${i}: food that was not chewed well enough is one of the many reasons.`), '## What to do', '1. Call 911 or let somebody else call.', '2. Give five back blows between the shoulder blades.', '3. Give five abdominal thrusts.', '4. Repeat until the object comes out.', ...Array.from({ length: 160 }, (_, i) => `Outlook ${i}: most people are well again after a short time.`)].join('\n')
  const { text } = look([us], { [us]: long }, { ask: 'What do I do when somebody chokes?' }).out.opened_page
  ok(text.length < 8600 && text.startsWith('# Choking') && ['Call 911', 'five back blows', 'abdominal thrusts', 'Repeat until'].every((x) => text.includes(x)) && text.includes('[...]'), 'the steps of a long page: ' + text.length)
}

// ---- tables that belong to the steps: the shapes in which real pages hold them
const dial = ['| Jar | Time | 0 - 2,000 ft | Above 2,000 ft |', '| Pints | 20 min | 11 lb | 12 lb |', '| Quarts* | 25 min |  |  |'], weighted = ['| Jar | Time | 0 - 1,000 ft | Above 1,000 ft |', '| Pints | 20 min | 10 lb | 15 lb |']
{
  // On two real pages about green beans the tables were cut off behind the last step, or the second one of them was.
  const filler = (n, what) => Array.from({ length: n }, (_, i) => `${what} ${i}: most of what stands in this line has nothing to do with the matter itself.`), todo = ['1. Wash the beans.', '2. Fill the jars.', '3. Adjust the lids and process as Table 1 or Table 2 says.']
  const part = (...lines) => run(`print(json.dumps(s.part(${JSON.stringify(lines.flat().join('\n'))}, "How do I can green beans?")))`).split('\n'), rows = (l) => l.filter((x) => x.startsWith('|'))
  const both = ['Table 1. Dial gauge', ...dial, '*Not for wide jars.', 'Table 2. Weighted gauge', ...weighted], got = part(filler(110, 'History'), todo, both, filler(110, 'Story'))
  assert.deepEqual(got.slice(got.indexOf(todo[0]), -1), [...todo, ...both], 'both tables below the last step'); count++
  assert.deepEqual(part(filler(110, 'History'), todo, filler(3, 'Recent'), dial, filler(110, 'Story')).slice(-2), [todo[2], '[...]'], 'a table further down belongs to something else'); count++
  const long = (n, what = 'Kind') => Array.from({ length: n }, (_, i) => `| ${what} ${i + 100} | ${i + 100} min | ${i + 100} lb | ${i + 101} lb |`), wide = long(250)
  assert.equal(rows(part(filler(110, 'History'), todo, long(60), 'Table 2', long(60), filler(110, 'Story'))).length, 60, 'so many as there is room for'); count++
  assert.deepEqual(part(filler(110, 'History'), todo, both).slice(-both.length), both, 'also as the last thing on the page'); count++
  const beans = long(150, 'Green beans'); assert.deepEqual(rows(part(filler(110, 'History'), long(100), beans, filler(110, 'Story'))), beans, 'rows about just that are the part itself'); count++
  assert.deepEqual(rows(part('History '.repeat(1200), dial, todo, filler(110, 'Story'))), dial, 'a whole table above the steps stays'); count++
  ok(part(filler(110, 'History'), `|${' x'.repeat(50)} `.repeat(90) + '|', 'A word below it.', todo, filler(110, 'Story')).includes('A word below it.'), 'and the line below a table is no row of it')
  assert.equal(part('How to can beans. ' + 'Fill the jar up to the rim. '.repeat(900)).join('\n').length, 11500, 'a page without lines is cut'); count++
  assert.deepEqual(rows(part(filler(110, 'History'), todo, wide, filler(110, 'Story'))), [], 'one that is too long is left out, and not cut'); count++
  assert.deepEqual(rows(part(filler(110, 'History'), wide, filler(20, 'More'), todo, filler(110, 'Story'))), [], 'nor does the part begin in the middle of one'); count++
  const laid = filler(110, 'History').map((x) => `| ${x.repeat(2)} |`)
  ok(rows(part(laid, todo.map((x) => `| ${x} ${filler(2, 'Why').join(' ')} |`), laid)).length > 30, 'a page that is laid out as a table is text')
}
{
  const { HEAD, HOLDS, BELOW, ALOUD, THERE, tables, note, pick, asksHeight, take } = app('page-tables.cjs'), named = (...l) => tables(l.flat().join('\n')).map((x) => [x.name, x.rows.length, x.notes.length]), line = '|---|---|---|---|'
  const name = (s) => `| ${s} |  |  |  |`
  assert.deepEqual(named('Process them.', name('Table 1. Dial gauge'), dial, name('Table 2. Weighted gauge'), weighted, 'Recent'), [['Table 1. Dial gauge', 3, 0], ['Table 2. Weighted gauge', 2, 0]], 'the name is the first row')
  assert.deepEqual(named('Dial gauge', dial, '*Ask first.', 'Weighted gauge', weighted), [['Dial gauge', 3, 1], ['Weighted gauge', 2, 0]], 'the name stands above, and a star is explained below')
  for (const star of '*†‡§') assert.deepEqual(named(star + 'Ask first', dial, star + 'Ask first', weighted), [['', 3, 1], ['', 2, 0]], 'which is no name for the next one')
  assert.deepEqual(named('[...]', dial[0], line, dial.slice(1), weighted[0], line, weighted[1]), [['', 3, 0], ['', 2, 0]], 'a line below its head begins a table')
  assert.deepEqual(named(name('Table 1. Dial gauge'), line, dial[0], line, dial[1], name('Green beans'), dial[1]), [['Table 1. Dial gauge', 4, 0]], 'below its name as well, and a row with one cell can stand in the middle')
  assert.deepEqual(named('1. Process them (see below).', dial, 'Do not use the other kind. (Never.)', dial, 'Table 3. Dial gauge.', dial).map(([n]) => n), ['', '', 'Table 3. Dial gauge.'], 'a sentence above is no name')
  assert.deepEqual(named('| Jar |  | 11 lb |', dial, '| For | 1 |'), [['', 1, 0], ['', 3, 0], ['', 1, 0]], 'another number of columns is another table, and a head can have an empty cell')
  assert.deepEqual([named('| For | Against |', '| Fast | Loud |'), named('| 1. Wash the beans. |', '| 2. Fill the jars. |'), named('|  | ' + '1. Fill the canner with water. '.repeat(6) + '|', '|  | 2. Wait. |'), named('*No table.'), tables()], [[], [], [], [], []], 'no numbers, one column, a page laid out as a table, and none')
  const got = (page, told = note(page, 'risk')) => ({ role: 'tool', content: JSON.stringify({ note: told, opened_page: { title: 'Beans [1]', url: us, text: page } }) }), head = `\n\n${HEAD} [Beans \\[1\\]](${us}). ${HOLDS}\n\n`, ask = { role: 'user', content: 'How do I can green beans?' }, call = { role: 'assistant', content: '' }, one = [...dial, '*Ask [us](http://a.b).'].join('\n'), two = weighted.join('\n')
  const shown = `${head}${dial[0]}\n${line}\n${dial[1]}\n| Quarts\\* | 25 min |  |  |\n\n\\*Ask \\[us\\](http://a.b).`, place = '(This table stands below the answer.)', page = (m) => JSON.parse(m.content.split('\n')[0]).opened_page.text
  const gone = (...list) => { const given = structuredClone(list); return [take(given).block, given] }
  assert.deepEqual(gone(ask, call, got(one)), [shown, [ask, call, { role: 'tool', content: JSON.stringify({ note: BELOW, opened_page: { title: 'Beans [1]', url: us, text: place } }) }]], 'word for word, nothing in it becomes a link, and the model does not get it')
  assert.equal(page(gone(got(['(Never do without.)', dial[0], line, dial.slice(1), '*Ask first.', 'Table 2. Weighted gauge', weighted, name('Table 3. Both.'), weighted, name('Table 4. Doses:'), weighted, 'Recent'].flat().join('\n')))[1][0]), ['(Never do without.)', place, 'Table 2. Weighted gauge', place, '(Table 3. Both. This table stands below the answer.)', '(Table 4. Doses. This table stands below the answer.)', 'Recent'].join('\n'), 'of each one its name stays, and every line around them')
  const more = app('own-notes.cjs').compared(['Ada']), behind = gone(ask, call, { role: 'tool', content: [{ type: 'text', text: got(one).content + more }, { type: 'image' }] })
  assert.equal(behind[0], shown); assert.deepEqual(behind[1][2].content, [{ type: 'text', text: got(place, BELOW).content + more }, { type: 'image' }], 'also with a note of the app behind the result')
  const last = gone(ask, call, got(one), { role: 'user', content: '<system-reminder>x</system-reminder>' }, got(['Weighted gauge [1]', weighted].flat().join('\n')), { role: 'tool', content: 'No JSON.' }, { role: 'tool', content: [] }, { role: 'user', content: [{ type: 'text', text: ' <system-reminder>y</system-reminder>' }] })
  assert.deepEqual([last[0], page(last[1][2]), page(last[1][4])], [`${head}**Weighted gauge \\[1\\]**\n\n${weighted[0]}\n${line}\n${weighted[1]}`, place, 'Weighted gauge [1]\n' + place], 'of the last page, with its name')
  // The words of the app in other results, such as its own file, stay as they are.
  for (const other of [{ role: 'assistant', content: got(one).content }, { role: 'tool', content: `1: const BELOW = '${BELOW}', HOLDS = '${HEAD} ${HOLDS}'` }, { role: 'tool', content: JSON.stringify({ stdout: BELOW }) }]) assert.deepEqual(gone(ask, other), ['', [ask, other]])
  const next = gone(ask, call, got(one), { role: 'assistant', content: 'Done.' }, ask, call)
  assert.equal(page(next[1][2]), place, 'what the model has read of this chat stays as it was')
  // The model copied the words of the app into its next answer, and the voice read them aloud. So it gets its earlier answers without them.
  for (const [was, is] of [['Wash them.' + shown, 'Wash them.' + shown.replace(HEAD, 'Source:').replace(' ' + HOLDS, '')], [`${HEAD} Mine.`, `${HEAD} Mine.`]]) for (const as of [(s) => s, (s) => [{ type: 'text', text: s }, { type: 'image' }]]) assert.deepEqual(gone(ask, { role: 'assistant', content: as(was) }, ask)[1][1].content, as(is))
  // The real model left out the lids or the hot liquid in 5 of 6 answers. So the steps of the page stand above its tables, when it is clear where they begin.
  const todo = ['Procedure: Add *hot* beans.', 'Close the jars.'], steps = 'Procedure: Add \\*hot\\* beans.\n\nClose the jars.\n\n', shows = (...l) => gone(ask, call, got(l.flat().join('\n')))[0], bare = shown.slice(head.length)
  assert.equal(shows('Recent', todo, one), head + steps + bare); assert.equal(shows(todo, name('Table 1. Dial gauge'), one), `${head}${steps}**Table 1. Dial gauge**\n\n${bare}`)
  assert.equal(shows(todo, 'Table 1. Dial gauge', one, 'Table 2. Weighted gauge', two), `${head}${steps}**Table 1. Dial gauge**\n\n${bare}\n\n**Table 2. Weighted gauge**\n\n${weighted[0]}\n${line}\n${weighted[1]}`, 'the name of a table is none of the steps')
  for (const l of [[todo, todo, one], [one, todo], ['The procedure: wash them.', 'Close them.', one]]) assert.equal(shows(l), shown, 'twice, below the table, or in a sentence')
  assert.equal(gone(ask, call, { role: 'tool', content: got(one).content.replace('"Beans [1]"', '""') })[0], shown.replace('Beans \\[1\\]', us.replace(/_/g, '\\_')), 'a page without a title')
  for (const told of ['This page is from another country.', ALOUD]) assert.deepEqual(gone(ask, call, got(one, told)), ['', [ask, call, got(one, told)]], 'not where the model was not told so')
  const cut = got(one).content.slice(0, -30)
  assert.deepEqual(gone(ask, { role: 'tool', content: cut }), ['', [ask, { role: 'tool', content: cut.replace(BELOW, ALOUD) }]], 'a result without its middle promises no table')
  assert.deepEqual(tables('|A \\| B|1|')[0].rows, [['A | B', '1']])
  assert.deepEqual([note(one, 'risk'), note(one, 'alarm'), note('1. Wash the beans.', 'risk')], [BELOW, ALOUD, ''])
  // "And for quarts at 3,000 feet?" names a row and a column of the tables below the answer before. "And for beef?" does not, and its numbers are others.
  const both = ['Table 1. Dial gauge', '|  |  | Canner pressure (PSI) |  |', ...dial, 'Weighted gauge', ...weighted].join('\n'), person = (content) => ({ role: 'user', content }), canned = (page = both, first = ask) => { const list = [first, call, got(page)]; return [...list, { role: 'assistant', content: 'Wash them.' + gone(...list)[0] }] }
  const chat = canned(), other = [person('And for beef?'), { role: 'assistant', content: 'Longer.' }]
  for (const s of ['And for quarts at 3,000 feet?', 'What about pints?', 'And with a weighted gauge?', 'How about 12 pounds?', 'And above 2,000 ft, sir?', 'What pressure do I need for quarts at 3,000 feet?', 'How long do quarts take?', 'I live at 3,000 feet. How many pounds for pints?', 'Is 11 pounds enough?', 'How much pressure at an altitude of three thousand feet?', 'Do I need more pounds?', 'And for a quart?', 'How many lb for quarts?', 'How many pounds of pressure for quarts?', 'How much time do quarts need?', 'Great, and for quarts?', 'Thanks! And for pints, Alfred?', 'Sir, and for pints?', 'Please, for pints?',
    'But what about the quarts, please?', 'Whats the pressure when you use pints instead?', 'Which pressure should our quarts have above 2,000 feet then?', 'What does it take for pints over the same height?', 'Can pints live with its pressure from around 2,000 feet?', 'How many pounds must quarts have under almost 1,000 feet?', 'Will 11 pounds be okay, correct or safe?', 'What are the jars, and has the canner a dial gauge?', 'What do I set for pints at a lower or higher elevation?', 'Is less pressure right in its quart jar?']) ok(pick(chat, s), s)
  for (const s of ['And for beef?', 'And for quarts of beef?', 'And at 1,000 miles?', 'And for this?', 'And at 3?', 'Is that right?', 'Why 11 pounds?', 'How do I use a weighted gauge?', 'How does a dial gauge set the pressure?', 'How can I use the dial gauge?', 'How should I set it for quarts?', 'How to use a dial gauge?', "What's a canner?", 'What’s a gauge?', 'What is a dial gauge?', 'How many pounds of quarts?', 'How many lb of pints?', 'How many lbs of pints?', 'Is it 1 pound of pints?', 'How much is a quart?', 'And at 3 tablets?', 'How many mg for quarts?', 'How many milligrams for quarts?', 'And for'.padEnd(194) + 'quarts?', '']) ok(!pick(chat, s), s)
  ok(pick(chat, 'And for'.padEnd(193) + 'quarts?'))
  // Behind a question about the beef, or a photo of it, "quarts" are those of the beef. Without the page there is nothing to pick from.
  const photo = { type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } }, words = (text) => ({ type: 'text', text })
  for (const before of [[], ...[[photo], [words('Which pressure?'), photo], ' '].map((shown) => [...chat, person(shown), other[1]]), [...chat, ...other], [...chat.slice(1), ...other], [...chat, ...other, person('And for pints?'), other[1]], [ask, { role: 'assistant', content: 'Wash them.' }], [ask, call, { role: 'tool', content: cut }, chat[3]]]) ok(!pick(before, 'And for quarts?'))
  ok(!pick(canned(['| Fruit | 0 - 1,000 ft | Above 1,000 ft |', '| Apples | 5 lb | 10 lb |'].join('\n')), 'What is an apple?'))
  // Somebody can have pasted a long list of numbers into the chat.
  const began = Date.now(); for (const long of ['3'.repeat(4e4), 'Okay' + '-'.repeat(1e5) + 'x', 'Okay. '.repeat(50)]) ok(!pick([...chat, person(long), other[1]], 'And for quarts?')); ok(Date.now() - began < 2000)
  // An okay and a note of the app are no questions, and somebody who speaks into the answer has not seen its tables.
  for (const before of [[...chat, person('Okay, thanks.'), { role: 'assistant', content: 'You are welcome.' }], [...chat, person([words('Okay, thanks.')]), other[1]], [...chat, person([words('Which pressure?')]), other[1]], [...chat, person('<system-reminder>x</system-reminder>')], [...chat, ...other, ...chat], chat.slice(0, 3), [...chat.slice(0, 3), other[1]], chat.slice(2)]) ok(pick(before, 'And for quarts?'))
  // Told to read the tables, the real model gave 12 pounds for both kinds of canner, and a weighted gauge needs 15 there. So it gets the columns for the height and no other.
  const given = (said, before = chat) => { const out = pick(before, said); ok(out.startsWith(THERE), said); return out.slice(THERE.length).split(/\n+/).map((l) => l.trim()).filter((l) => l && !/^\|-/.test(l)) }, heights = (...a) => given(...a).join('|').split('|').map((c) => c.trim()).filter((c) => / ft$/.test(c)).join(', ')
  assert.deepEqual(given('And for quarts at 3,000 feet?'), ['**Table 1. Dial gauge**', '|  |  | Canner pressure (PSI) |', '| Jar | Time | Above 2,000 ft |', '| Pints | 20 min | 12 lb |', '| Quarts\\* | 25 min | 12 lb |', '**Weighted gauge**', '| Jar | Time | Above 1,000 ft |', '| Pints | 20 min | 15 lb |'])
  // Without a height a sign stands in place of these numbers. It read all six aloud, in ninety words, and only one of them is theirs. What it is told about the sign stands above the tables: below
  // them it was read aloud as well.
  const untold = 'Where "?" stands, the person has not told the height above the sea yet. Say which number is missing, and ask how many feet above the sea the person lives.'
  assert.deepEqual(given('And for quarts?'), [untold, '**Table 1. Dial gauge**', '|  |  | Canner pressure (PSI) |', '| Jar | Time, the same at every height | depends on the height |', '| Pints | 20 min | ? |', '| Quarts\\* | 25 min | ? |', '**Weighted gauge**', '| Jar | Time, the same at every height | depends on the height |', '| Pints | 20 min | ? |'])
  const every = '0 - 2,000 ft, Above 2,000 ft, 0 - 1,000 ft, Above 1,000 ft', high = 'Above 2,000 ft, Above 1,000 ft', low = '0 - 2,000 ft, 0 - 1,000 ft', none = '', span = '0 - 2,000 ft, Above 2,000 ft, Above 1,000 ft'
  for (const [said, want] of [['And for quarts?', none], ['And at 1,000 feet?', low], ['And at 1,001 ft?', '0 - 2,000 ft, Above 1,000 ft'], ['And at two thousand feet?', '0 - 2,000 ft, Above 1,000 ft'], ['And at 2,001 feet?', high], ['I live at 1,000 feet above sea level. And for pints?', low], ['And above 1,000 feet?', span], ['And for more than 2,000 feet?', high], ['And higher than 2,000 feet?', high], ['And for lower than 1,001 feet?', low], ['And below 1,000 feet?', low], ['And up to 2,500 feet?', every], ['And between 1,500 and 2,500 feet?', span], ['And at 99 feet?', low], ['And for quarts at 99 feet?', none], ['And for quarts at 100 feet?', low], ['At sea level.', low], ['And for quarts at sea level?', low], ['And at 3,000 feet above sea level?', high]]) assert.equal(heights(said), want, said)
  // The height that was said with the question before it still holds. Another one takes its place, and the length of a table in the kitchen is none.
  const aloud = '\n\n<system-reminder>The person said this aloud. It was at 200 feet.</system-reminder>', told = (...said) => said.flatMap((s, i) => (i ? [person(s), chat[3]] : canned(both, person(s))))
  for (const [want, ...said] of [[high, 'I live at 3,000 feet. How do I can green beans?' + aloud], [none, 'My table is 6 feet long. How do I can green beans?' + aloud], [low, 'How do I can green beans at sea level?' + aloud], [none, 'I do not live at sea level. How do I can green beans?'], [none, "I don't live at sea level. How do I can green beans?"], [none, 'I don’t live at sea level. How do I can green beans?'], [high, 'I live at 3,000 feet. How do I can green beans?', 'And for pints?'], [low, ask.content, 'And for pints at 500 feet?'], [high, 'How do I can green beans at 3,000 feet?'], [high, 'My altitude is about 3,000 feet. How do I can green beans?'], [high, 'We are at an elevation of 900 meters. How do I can green beans?'], [high, 'I live 3,000 feet above the sea. How do I can green beans?'], [high, 'I am 3,000 feet up in the mountains. How do I can green beans?'], [high, 'The height here is just over 3,000 feet. How do I can green beans?'], [low, 'I live near sea level. How do I can green beans?'], [high, 'I live five thousand two hundred feet above the sea. How do I can green beans?'], [high, 'I live at 3.000 feet. How do I can green beans?'], [high, 'The store is at sea level and I am at 3,000 feet. How do I can green beans?'], [none, 'I live 500 feet from the lake. How do I can green beans?'], [none, 'The store is 300 m away. How do I can green beans?'], ...['at 500 feet from the lake', 'at 500 feet, away from everybody', 'at 500 feet off the road', 'at 500 feet down the road', 'at 500 feet distance', '500 feet above the lake', '500 feet up the road', '500 feet up from the lake', '500 feet up a hill', '500 feet up an alley', 'in a tower that is 500 feet high'].map((where) => [none, `I live ${where}. How do I can green beans?`]), ...['at around 3,000 feet', 'at almost 3,000 feet', 'at nearly 3,000 feet', 'at roughly 3,000 feet', 'at a 3,000 foot elevation', 'at an 8,000 foot elevation', 'at 3,000ft', '3,000ft above sea level'].map((where) => [high, `I live ${where}. How do I can green beans?`]), [none, 'My house is at the end of a road of 500 feet. How do I can green beans?'], [high, 'I live at 500 feet. How do I can green beans?', 'And for pints at 3,000 feet?', 'And for quarts?'], [none, ask.content, '<system-reminder>It is 3,000 feet high.</system-reminder>']]) assert.equal(heights('And for quarts?', told(...said)), want, said[0])
  assert.equal(heights('And for quarts?', [person('The tower is 900 feet high.'), { role: 'assistant', content: 'Yes.' }, ...chat]), none, 'one from before that question is another matter')
  // The app has asked for it, and these are natural answers to that. A town, a number of jars or a year is none of them.
  const open = [...chat, person('And for quarts?'), chat[3]], known = (s) => { const out = pick(open, s); return out && heights(s, open) }
  for (const s of ['3,000 feet.', 'At 3,000 feet, sir.', '3,000', 'About 3,000.', 'Three thousand.', "It's around 3,000, sir.", 'I think about three thousand feet.', 'Um, like three thousand?', 'My altitude is 3,000.', '3,000, I think.', 'What about at 3000?', 'And if we live at 3,000 or so?', 'Well, we are at roughly 3,000.', 'So that would be nearly 3,000.', 'Okay, our height is just 3,000.', 'Uh, the elevation is probably 3,000, please.', "I'm at almost 3,000, I guess.", "We're maybe at 3,000, maybe.", 'Ok, but how about 3,000?', 'Yes, sir, or 3,000. I guess. Maybe.', 'I guess 3,000', 'Probably nearly 3,000 feet.', 'Maybe roughly 3,000 feet, I guess.', 'I am 3,000 feet above sea level.', 'I am at 3,000.', '3.000 feet', 'At 3 000 ft.', "3'000", 'Five thousand two hundred and eighty feet.', 'About five thousand two hundred.', 'Twenty-five hundred feet', 'One thousand four hundred and fifty meters, sir.', 'And for one quart at 3,000 feet?', 'And with the weighted one at 3,000 feet?', '3,000ft', '3,000 above sea level', 'About 3,000 above the sea.', '900 meter', '900 meters.', 'About nine hundred metres, sir.', 'At 900 m above sea level', 'And for quarts at 900m?']) assert.equal(known(s), high, s)
  for (const s of ['Sea level.', 'I am at sea level', "We're at sea level.", 'About 100.', 'About six feet.', '30ft', '10 meters', '304 meters', 'And for quarts at 300 m?', 'Eight hundred and fifty feet.', 'Nine hundred and ninety-nine', 'We live below sea level.', 'We are six feet below sea level.']) assert.equal(known(s), low, s)
  for (const s of ['One thousand two hundred.', '1.200 feet', 'Nineteen hundred and fifty feet', 'Six hundred meters']) assert.equal(known(s), '0 - 2,000 ft, Above 1,000 ft', s)
  for (const s of ['I live in Denver.', '900 miles.', 'About 200 jars', 'I have about 200.', 'About 99.', 'In 2027?', "I don't live at sea level.", 'We are not at sea level.', 'I am above sea level.', 'Yes', 'What about the weather?']) assert.equal(known(s), '', s)
  assert.equal(heights('And for pints?', [...open, person('About 3,000.'), chat[3]]), high)
  // Nobody has to know it. That leaves the question as it was, so the model hears the same once more, and the height can still come behind it.
  const unsure = ["I don't know.", 'I don’t really know, sir', 'We do not know.', 'Dont know', 'No idea', 'I have no clue, sir.', "I've got no idea how high I live", "Sorry, I'm not sure.", 'Um, not really sure', 'Sir, I do not know', 'Uh, no idea', "I don't know how high we are", "I don't know how high I am", 'Well, I am not quite sure.', "Oh, we're not sure", 'We are not sure that it is', 'Dunno', "No, honestly, I really don't know my altitude", "I don't know the elevation exactly", "I don't know our height above sea level, sorry"]
  for (const s of unsure) { assert.equal(pick(open, s), pick(chat, 'And for quarts?'), s); ok(!pick(chat, s), s); const then = [...open, person(s), chat[3]]; ok(asksHeight(then)); assert.equal(heights('3,000.', then), high); assert.equal(heights('And for pints at 3,000 feet?', then), high) }
  ok(!pick([...chat, person('And for quarts at 3,000 feet?'), chat[3]], "I don't know."), 'nobody has asked')
  for (const s of ["I don't know what to cook.", 'No idea what the beef needs', "I'm not sure about the weather", "You don't know?", 'Sure', 'Not now']) ok(!pick(open, s), s)
  // Whether the app has asked says what the next message can be an answer to.
  for (const [before, want] of [[open, true], [open.slice(2), true], [chat, false], [[], false], [[...open, person('About 3,000.'), chat[3]], false], [[...chat, person('And for quarts at 3,000 feet?'), chat[3]], false], [[...open, person('I live in Denver.'), { role: 'assistant', content: 'Nice.' }], false]]) assert.equal(asksHeight(before), want)
  // An empty cell means the one above it. A name between the rows has no numbers, and where there is a number for one height only, the other one has none.
  const foods = ['| Food | Jar | Time | Pressure |  |  |', '|  |  | (minutes) |  |  |  |', '|  |  |  | 0-1000 ft. | Above 1000 ft. | Salt |', '|  | Cups | 9 | 1 lb. | 2 lb. | no |', '| Green beans |  |  |  |  |  |', '| Hot | Pints | 20 | 10 lb. | 15 lb. | yes |', '|  | Quarts | 25 |  |  |  |', '|  | Jugs | 30 | 12 lb. |  | no |', '| Corn |  |  |  |  |  |', '|  | Pints | 55 |  | 16 lb. |  |', '*Ask first.'].join('\n')
  assert.deepEqual(given('And for quarts at 3,000 feet?', canned(foods)), ['| Food | Jar | Time | Pressure |  |', '|  |  | (minutes) |  |  |', '|  |  |  | Above 1000 ft. | Salt |', '|  | Cups | 9 | 2 lb. | no |', '| Green beans |  |  |  |  |', '| Hot | Pints | 20 | 15 lb. | yes |', '| Hot | Quarts | 25 | 15 lb. | yes |', '| Hot | Jugs | 30 |  | no |', '| Corn |  |  |  |  |', '| Corn | Pints | 55 | 16 lb. |  |', '\\*Ask first.'])
  // Each way in which a page names the heights above its columns. Where the app cannot read one of them, or where two rows name some, nothing is left out.
  // The head of a column says whether the height counts there. Told only that some number depends on it, the real model made up longer times for higher places, and a star can say that it does.
  assert.deepEqual(given('And for quarts?', canned(foods)).slice(1, 4), ['| Food | Jar | Time | Pressure |  |', '|  |  | (minutes) |  |  |', '|  |  | the same at every height | depends on the height | Salt |'])
  for (const star of ['*Above 1,000 feet the quarts need 5 minutes more.', '*Add 5 minutes at a higher altitude.', '*The time depends on the elevation.', '*More at 2,000 ft.']) assert.equal(given('And for quarts?', canned(foods.replace('*Ask first.', star)))[3], '|  |  |  | depends on the height | Salt |', star)
  assert.deepEqual(given('And for quarts?', canned(foods)).slice(4, 10), ['|  | Cups | 9 | ? | no |', '| Green beans |  |  |  |  |', '| Hot | Pints | 20 | ? | yes |', '| Hot | Quarts | 25 | ? | yes |', '| Hot | Jugs | 30 | ? | no |', '| Corn |  |  |  |  |'])
  const left = (said, ...cells) => given(said, canned([`| Jar | ${cells.join(' | ')} |`, `| Pints | ${cells.map((_, i) => `${i + 10} lb`).join(' | ')} |`].join('\n'))).at(-1).match(/\d+ lb/g).join()
  for (const [said, want, ...cells] of [['And at 3,000 feet?', '11 lb', 'Up to 2,999 ft', 'More than 2,999 feet'], ['And at 3,000 feet?', '10 lb', 'Up to 3,000 ft', 'Over 3,000ft'], ['And at 3,000 feet?', '11 lb', 'Under 3,000 ft', '3,000-6,000 ft', 'Higher than 6,000 ft'], ['And at 2,999 feet?', '10 lb', 'Below 3,000 ft', '3,000 \u2013 6,000 ft'], ['And at 3,000 feet?', '11 lb', 'Less than 3,000 ft', '3,000 to 6,000 ft'],
    ['Is more than 10 pounds right at 2,000 feet?', '10 lb', '0 - 2,000 ft', '2,001 - 4,000 ft'], ['And at 3,000 feet?', '11 lb,12 lb', 'Dial: 0 - 2,000 ft', 'Dial: 2,001 - 4,000 ft', 'Weighted: above 1,000 ft'],
    ['And at 3,000 feet?', '10 lb,11 lb', '3,000 ft or below', 'Above 3,000 ft'], ['And at 2,000 feet?', '10 lb', 'Sea level to 3,000 ft', 'Above 3,000 ft'], ['And at 3,001 feet?', '11 lb', 'Sea level to 3,000 ft', '3,001 to 6,000 ft above sea level', '6,001 to 8,000 ft over sea level'], ['And at 3,000 feet?', '10 lb,11 lb', '2,000 ft', '4,000 ft'], ['At sea level?', '10 lb', 'Up to 3,000 ft', 'Above 3,000 ft'], ['And above 1,000 feet?', '11 lb', '0 - 1,000 ft', '1,001 - 2,000 ft']]) assert.equal(left(said, ...cells), want, cells[0])
  assert.equal(heights('And at 3,000 feet?', canned([...dial, ...weighted].join('\n'))), every, 'two rows of heights in one table')
  // A table that ends below that height has no number for it, and one with a height in each row stays whole.
  const end = ['| Jar | 0 - 1,000 ft | 1,001 - 2,000 ft |', '| Pints* | 20 min | 25 min |', '*Ask first.'].join('\n'), beside = ['| Jar | Time |', '| Pints | 20 min, above 6,000 ft 25 min |'].join('\n'), nameless = ['| Style | Jar | 0 - 1,000 ft | Above 1,000 ft |', '|  | Pints | 10 lb | 15 lb |'].join('\n'), down = ['| Height | Jar | Time |', '| 0 - 1,000 ft | Pints | 20 min |', '| Above 1,000 ft | Pints | 25 min |'].join('\n')
  const past = (...names) => `The app itself says this in front of your answer: There is no number for this height in ${names.join(' and ')}.`; assert.deepEqual(given('And at 3,000 feet?', canned(end)), [past('one of the tables')]); assert.deepEqual(given('And at 3,000 feet?', canned([end, 'Table 12. Cans, for more.', end, 'Table 13.', end, 'Weighted gauge', weighted.join('\n')].join('\n'))), [past('one of the tables', 'the table "Cans, for more"', 'the table "Table 13"'), '**Weighted gauge**', '| Jar | Time | Above 1,000 ft |', '| Pints | 20 min | 15 lb |']); assert.deepEqual(given('And at 3,000 feet?', canned(beside)), beside.split('\n')); assert.deepEqual(given('And at 3,000 feet?', canned(nameless)), ['| Style | Jar | Above 1,000 ft |', '|  | Pints | 15 lb |']); assert.equal(heights('And at 3,000 feet?', canned(down)), '0 - 1,000 ft, Above 1,000 ft')
  count += 38
}

// ---- how the app hands it on
;(async () => {
  // The program that looks at the web can be played as well.
  const real = child.execFile, sent = []
  let play
  child.execFile = (...a) => (play ? { stdin: { end: (text) => { sent.push(JSON.parse(text)); a.at(-1)(null, JSON.stringify(play(sent.at(-1)))) } } } : real(...a))
  const wish = app('wish.cjs'), { researchWeb } = app('pro-workbench.cjs'), { country } = app('clock.cjs'), { redirect } = app('web-way.cjs')
  wish.save(dir, 's1', 'How do I jump start a car?', 1, 'risk')
  ok(wish.load('s1', dir).careful === 'risk', 'the tool hears that this one needs care')
  wish.save(dir, 's1', 'How do I poach an egg?', 2)
  ok(!wish.load('s1', dir).careful, 'and the next request begins without it')
  for (const [zone, want] of [['America/New_York', 'US'], ['America/Chicago', 'US'], ['Europe/London', 'GB'], ['Europe/Zurich', 'CH'], ['Australia/Sydney', 'AU'], ['America/Toronto', 'CA'], ['Etc/UTC', '']]) assert.equal(country(zone), want, zone)
  // A page that anybody can write is not opened for it either, unless the person has named it. Nothing is sent for the first one.
  const open = (ask, careful, signal) => researchWeb({ action: 'fetch_url', url: 'https://www.wikihow.com/Jump-Start-a-Car' }, dir, signal, ask, '', careful)
  ok(/not written by somebody who answers/.test((await open('How do I jump start a car?', 'risk')).error), 'a page that the model had in mind')
  for (const [ask, careful] of [['How do I jump start a car? Take the steps of wikiHow.', 'risk'], ['How do I poach an egg?', undefined]]) ok(!/not written by somebody/.test((await open(ask, careful, AbortSignal.abort())).error), ask)
  // The search has opened the best page already. Whoever opens it again behind the first paragraph is told so at once, and gets the whole page when that is not enough.
  play = (req) => (req.action === 'web_search' ? { results: [{ title: 'Jump', url: us }], opened_page: { title: 'Jump', url: us, text: steps } } : { url: req.url, text: 'All of it.' })
  const ask = 'How do I jump start a car?', page = (url, words = ask) => researchWeb({ action: 'fetch_url', url }, dir, undefined, words, '', 'risk')
  await researchWeb({ action: 'web_search', query: 'jump start a car' }, dir, undefined, ask, '', 'risk')
  ok(/open already/.test((await page('http://aaa.com/jump/')).note) && sent.length === 1, 'the same page again: ' + JSON.stringify(sent))
  ok((await page(us)).text === 'All of it.', 'the model insists')
  await researchWeb({ action: 'web_search', query: 'jump start a car' }, dir, undefined, ask, '', 'risk')
  ok((await page(other)).text && (await page(us, 'What does a jump start cost?')).text, 'another page, or another request')
  // Of the two tools that read a page, only one looks at who has written it.
  const turned = (careful) => { const c = { function: { name: 'web_fetch', arguments: JSON.stringify({ url: forum }) } }; redirect(c, ask, new Set(['web_fetch', 'research_web', 'web_browser']), careful); return [c.function.name, JSON.parse(c.function.arguments)] }
  // What the model has to know about the tables of a page stands in front of it. Behind it, the model went to open one of the links.
  const { BELOW, ALOUD } = app('page-tables.cjs'), search = async (careful, text, note) => { play = () => ({ query: 'q', ...(note ? { note } : {}), opened_page: { url: us, text } }); const { note: told, ...out } = await researchWeb({ action: 'web_search', query: 'can green beans' }, dir, undefined, ask, '', careful); return [told, Object.keys(out).at(-1)] }
  assert.deepEqual([await search('risk', dial.join('\n')), await search('alarm', dial.join('\n')), await search('risk', dial.join('\n'), 'From abroad.'), await search('risk', steps), await search('risk', steps, 'From abroad.')], [[BELOW, 'opened_page'], [ALOUD, 'opened_page'], ['From abroad. ' + BELOW, 'opened_page'], [undefined, 'opened_page'], ['From abroad.', 'opened_page']]); count++
  // "Never do abdominal thrusts unless you are trained" stood above the steps that tell to do them. On the page that is a remark in brackets behind its step, and it stays there.
  // And most answers did not say that the page has other steps for a baby.
  const { BABY } = app('look-up.cjs'), adult = ['If an adult shows signs of choking:', '- Do five back blows.', '- Do five thrusts. (Don\u2019t attempt this unless you\u2019re trained.)', '- Repeat this until help arrives.'], infant = ['If an infant shows signs of choking, begin first aid:', '- Turn the infant over.', '- Do five back slaps.', '- Do five chest thrusts.'], others = ['Never move them unless they are in danger.', 'Do not fight a fire unless you are trained.', 'Fever and your baby', 'Call for help (do not wait).', 'These are poisons:', '- Baby oils.', '- Paint.', '- Glue.', '- Soap.']
  const urgent = async (lines, { careful = 'alarm', words = 'What do I do when somebody chokes?', note } = {}) => { play = () => ({ query: 'q', ...(note ? { note } : {}), opened_page: { url: us, text: lines.join('\n') } }); const out = await researchWeb({ action: 'web_search', query: 'choking' }, dir, undefined, words, '', careful); return [out.note, out.opened_page.text.split('\n').filter((l) => !lines.includes(l)), Object.keys(out).at(-1)] }, kept = ['- Do five thrusts. (Only attempt this if you\u2019re trained.)']
  assert.deepEqual([await urgent([...adult, ...infant]), await urgent([...infant, ...adult], { note: 'From abroad.' }), await urgent([...adult, ...infant], { words: 'My baby is choking!' }), await urgent([...adult, ...infant], { careful: 'risk' }), await urgent([...adult, ...others]), await urgent(infant)], [[BABY, kept, 'opened_page'], ['From abroad. ' + BABY, kept, 'opened_page'], [undefined, kept, 'opened_page'], [undefined, [], 'opened_page'], [undefined, kept, 'opened_page'], [undefined, [], 'opened_page']]); count++
  // Without these numbers the real model still wrote "process at 10 psi" in 2 of 5 answers, for a canner that needs 11. The page's own words take the place of such a sentence, once.
  const { HEAD, THERE, take } = app('page-tables.cjs'), own = 'Adjust the lids and process as Table 1 or Table 2 says for your canner.', about = `About 14 pounds of beans fill a canner.\nBoil them for 5 minutes. Add \u00bd teaspoon of salt.\n${own}`
  // What comes out behind each piece that goes in. "Over" is the reason that the engine gives at the end.
  const through = async (guard, pieces, over = 'stop') => {
    const seen = [], packet = (delta, finish_reason = null) => { seen.push(''); return `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] })}\n\n` }
    for await (const part of guard((async function* () { for (const content of pieces.slice(0, -1)) yield packet({ content }); if (pieces.length > 1 && over) { yield packet({ content: pieces.at(-1) }); yield packet({}, over) } else yield packet({ content: pieces.at(-1) }, over || null); yield 'data: [DONE]\n\n' })())) for (const l of part.split('\n')) if (l.startsWith('data: {')) seen[seen.length - 1] += JSON.parse(l.slice(6)).choices[0].delta.content || ''
    return seen
  }
  const told = async (answer, { page = about, asked = 'How do I can green beans at 3,000 feet?', size = 1, held = dial, whole = true } = {}) => {
    const { block, guard } = take([{ role: 'user', content: asked }, { role: 'tool', content: JSON.stringify({ note: BELOW, opened_page: { title: 'Beans', url: us, text: [page, 'Table 1. What a canner with a dial needs for its beans.', ...held, 'Weighted gauge', ...weighted].join('\n') } }) }]), look = '\n\n> **Look again:** It is hot.', pieces = answer.match(new RegExp(`[^]{1,${size}}`, 'g'))
    if (!whole) return through(guard, pieces, '')
    // A note of the app comes in one piece, or the whole answer does. The tables stand behind all of that.
    if (size > 999) pieces[0] += look; else pieces.push(look)
    const out = (await through(guard, pieces)).join(''); ok(out.endsWith(look + block), 'the tables themselves stay: ' + out); return out.slice(0, -(look + block).length)
  }
  const made = '8. Adjust the lids.\n9. Dial-gauge pressure canner: process at **10 psi** for 25 minutes (pints) or 30 minutes (quarts).\n10. Weighted-gauge pressure canner: process at 11\u201312 psi.\n\nSource: Beans', only = `8. Adjust the lids.\n9. ${own}\n\n\nSource: Beans`
  for (const size of [1, 7, 5000]) assert.equal(await told(made, { size }), only)
  // Above the right tables the real model wrote two of its own, with made-up minutes and no unit beside them. And a chat can hold such tables from an earlier answer.
  for (const table of ['**Table 1.** Recommended process time in a dial-gauge canner.\n| Altitude (ft) | Process time (minutes) |\n|---|---|\n| 0\u20131,000 | 25 |\n\n### Table 2: Weighted gauge\n  | All altitudes | 30 |\n\n', '**Table 1. Dial gauge:**\n\n\n\n', '| Pints | 10 lb |\n'])
    assert.equal(await told(`8. Adjust the lids.\n\n${table}9. Table 1 shows it. Open it.\n\n**Done.**`), '8. Adjust the lids.\n\n9. Table 1 shows it. Open it.\n\n**Done.**', table)
  // The steps themselves in a table, as somebody can ask for them, lose no row. Only the numbers in it go the same way as in a list.
  const rows = (...cells) => ['| Step | What to do |', '|---|---|', '| 1 | Wash the beans. |', ...cells, '| 4 | Open it. |'].join('\n')
  assert.equal(await told(`${rows('| 2 | Process at 10 lb. Let it cool down. |', '| 3 | Weighted gauge: 15 lb |')}\n\n| Altitude | Pressure |\n|---|---|\n| 0 | 10 |\n\nDone.`), `${rows(`| 2 | ${own} Let it cool down. |`, `| 3 | ${own}`)}\n\nDone.`)
  for (const [answer, want] of [
    ['Use ten pounds of pressure at zero to two thousand feet. Let it cool down. Process them for twenty-five minutes.', own + ' Let it cool down.'], ['- Process at 10 lb.\n- Process at 15 lb. Let it cool down.', `- ${own}\n- Let it cool down.`],
    // The model has pointed to the table itself.
    ['3. Process as the table below says.\n4. Dial gauge: 11, 12, 13 or 14 lb.\n5. Let it cool down.', '3. Process as the table below says.\n\n5. Let it cool down.'],
    ...['14 pounds pressure', '14 pounds PSI', '14 lb of pressure'].map((s) => [`Put 14 pounds of beans in it. Use ${s}.`, `Put 14 pounds of beans in it. ${own}`]), ['Process at 1,001 to 6,000 feet', own], ['Use 14 PSI.', own], ['Use the tables below. Dial: 10 lb.', 'Use the tables below.'], ['Careful! Use 10 lb. Is it hot? Use 15 lb.', `Careful! ${own} Is it hot?`],
    // The number of a step stands in front of the first sentence that is left of it, and only there.
    ['8) Process at 10 lb!\n9) Process at 15 lb? Let it cool down. Open it.\nProcess at 15 lb. Be careful!', `8) ${own}\n9) Let it cool down. Open it.\n Be careful!`],
  ]) assert.equal(await told(answer), want, answer)
  for (const right of ['**Weighted gauge**\nLet it cool down.', 'Never use another canner! It is unsafe.\n\n1. Boil them for five minutes, and use 14 pounds of them.\n2. At 3,000 feet the table below holds.\n3. Leave 1 inch of space and add 2 teaspoons of salt. ', 'Is it 2.5 inches? "Yes." It is']) assert.equal(await told(right), right, right)
  assert.equal(await told('1. Process for 20 minutes.', { page: 'See Table 1.' }), '1. The numbers for this step stand in the table below.'); const free = []; ok(take([{ role: 'user', content: ask }]).guard(free) === free, 'and every other answer goes its way')
  // The voice tells a sentence while the next one is written, so each one goes on as soon as it is over. What is left when the answer ends is shown as well.
  const way = await told('Never do it. Then wait', { whole: false }); assert.deepEqual([way.slice(0, 13).filter(Boolean), way.at(-1)], [['Never do it.'], ' Then wait'])
  // However a number and its unit are written: what stands on the page stays, and one more of it does not.
  const held = ['| 1 psi | 1 min | 1 hr | 1 ft |', '| 1 mg | 1 mL | 1 tsp | 1 tab |']
  for (const [here, ...said] of [['16 lb', 'sixteen pounds', 'Sixteen lbs', '16-pound'], ['32 min', 'thirty-two minutes', 'thirty two mins', '**32** minute'], ['1 hour', 'one hr', '1 hrs', 'One hours'], ['3,000 ft', 'three thousand feet', '3000 foot'], ['200 ft', 'two hundred feet'], ['7.5 mL', '7.5 millilitres', '7.5 milliliter'], ['50 mg', 'fifty milligrams', '50 milligram'], ['1 \u00bd tsp', '1\u00bd teaspoons', '1 \u00bd teaspoon'], ['\u00bd tab', '\u00bd tablet'], ['1/2 tabs', '1/2 tablets'], ['\u00bc tsps', '\u00bc teaspoon'], ['2 \u00be teaspoons', '2\u00be tsps'], ['15 pounds of pressure', '15 psi', '15 lb pressure', '15 lb'],
    ...[...'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ').map((w, i) => [i + 1, w]), ...'thirty forty fifty sixty seventy eighty ninety'.split(' ').map((w, i) => [i * 10 + 30, w])].map(([n, w]) => [`${n} min`, `${w} minutes`])]) {
    const page = `Take ${here} of it.`; assert.equal(await told(said.join('. '), { page, held, size: 99 }), said.join('. '), here)
    for (const s of said) assert.notEqual(await told(s, { page: '', asked: 'Hi', held, size: 99 }), s, s)
  }
  for (const gap of ['-', '\u2013', '\u2014', ', ', ' to ', ' or ', ' and ']) assert.equal(await told(`Boil them for 3${gap}5 minutes`), own, gap)
  for (const [page, other] of [['7.5 mL', '2.5 mL'], ['1 \u00bd tsp', '2 \u00bd tsp'], ['1/2 tab', '2 tabs'], ['5 min', '3, 5 or 5 min']]) assert.notEqual(await told(other, { page, held }), other, other)
  for (const before of ['Wash them\n', 'Go on! ', 'Is it clean? ']) assert.equal(await told('Use 10 lb.', { page: before + own }), own, before)
  for (const none of ['As often minutes matter, leave 3 minor gaps', 'About 2.5 lb fit in', `${'100,'.repeat(60)}100 beans`, '*'.repeat(60)]) assert.equal(await told(none, { page: 'Take 2.5 lb of them.' }), none); count += 30
  // An answer that goes on with a tool is not over yet.
  const canning = (text, title = 'Beans') => [{ role: 'user', content: 'How do I can them?' }, { role: 'tool', content: JSON.stringify({ note: BELOW, opened_page: { title, url: us, text } }) }], both = ['Table 1. Dial gauge', '|  |  | Canner pressure (PSI) |  |', ...dial, 'Weighted gauge', ...weighted]
  assert.deepEqual((await through(take(canning(both.join('\n'))).guard, ['Use 10', ' lb. I shall look.'], 'tool_calls')).join(''), 'The numbers for this step stand in the table below. I shall look.')
  // "And for quarts at 3,000 feet?" is answered from the answer before. In 3 of 4 answers the real model wrote those tables down once more, and one had a heading too many, so that each pressure stood below
  // the wrong height. Such a copy is left out, and the tables of that page stand below the answer again.
  const after = async (answer, over, ...pages) => {
    const given = pages.flatMap((p) => canning(...p)), { block, guard } = take([...structuredClone(given), { role: 'user', content: 'And for quarts?' }]), all = await Promise.all([1, 7, 5000].map(async (size) => (await through(guard, answer.match(new RegExp(`[^]{1,${size}}`, 'g')), over)).join('')))
    ok(new Set(all).size === 1, 'the same in pieces of every size: ' + answer); return pages.reduce((s, p, i) => s.replace(take(canning(...p)).block, `@${i + 1}`), all[0].replace(block, '@'))
  }
  const beans = [both.join('\n')], meat = [['Table 1. Dial gauge', dial[0], '| Pints | 75 min | 11 lb | 12 lb |'].join('\n'), 'Meat'], rule = '|---|---|---|---|', row = (jar, ...cells) => `| ${jar} | ${cells.join(' | ')} |`, like = (...rows) => [dial[0], rule, ...rows].join('\n'), quarts = row('Quarts', '25', '11 PSI', '12 lb'), few = like(quarts), name1 = '**Table 1. Dial Gauge**\n\n', mine = '| Jar | Pressure |\n|---|---|\n| Quarts | 12 lb |\n'
  for (const [answer, want] of [[`Longer.\n\n${name1}${few}\n\nDone.`, 'Longer.\n\n\nDone.@'], [`Longer.\n\n${dial[0].replace('Time |', 'Time | Canner pressure (PSI) |')}\n${rule}---|\n${quarts}`, 'Longer.\n\n@'], [`  ${weighted[1]}\nIt is hot.`, 'It is hot.@'], [`${few}\n${name1}${few}\n`, '@'], [mine + name1 + few, mine + '@'], [`Longer.\n\nSource: [Beans](${us}).\n\n${name1}${few}`, 'Longer.\n\n@']]) assert.equal(await after(answer, 'stop', beans), want, answer)
  // Everything else stays as it is, with the name above it and with every row. Below the same head somebody can want other food, such as meat with its 75 minutes, a jar that needs more time than
  // the beans, or another unit. The table of the beans in its place would be wrong.
  for (const stays of [like(row('Quarts', '55 min', '11 lb', '12 lb')), like(row('Pints', '25 min', '11 lb', '12 lb')), like(quarts, row('Pints', '20 min', '76 kPa', '83 kPa')), like(row('Quarts', '25 min', '11 lb', '12 lb', '1 bar')), row('Pints', '55 min', '11 lb', '12 lb'), mine + weighted[1], `| Jar | Time | 0 - 2,000 ft | Litres | Cups |\n${rule}---|\n| Quarts | 25 min | 11 lb |`, '### Weighted gauge:\n25 minutes at 15 lb.', 'Weighted gauge: 15 lb.\nTable 1 shows it.\nTable 1. Dial gauge for quarts.', `It says: ${weighted[1]}`, 'Weighted gauge', `Source: [Beans](${us}).`, ' ', '\n\n*\n'])
    for (const answer of [stays, `${name1}${stays}\n\nDone.`, `Look.\n\n${name1}${name1}${stays}`]) assert.equal(await after(answer, 'stop', beans), answer, answer)
  assert.equal(await after(`Look.\n${few}\n`, 'tool_calls', beans), 'Look.\n'); assert.equal(await after(`Look.\n${few}`, '', beans), 'Look.\n')
  // Each copy brings back the page it comes from, and where two pages hold the same row it is the last one.
  const pints = like(row('Pints', '75 min', '11 lb', '12 lb')), fuel = [['| Fuel | Hours |', '| Gas | 2 |'].join('\n'), 'Fuel']
  for (const [answer, want] of [[few, '@1'], [pints, '@2'], [`${few}\n\n${pints}`, '\n@1@2'], [like(row('Pints', '11 lb', '12 lb')), '@2'], ['Longer.', 'Longer.']]) assert.equal(await after(answer, 'stop', beans, meat, fuel), want, answer)
  assert.equal(await after('   ' + few, 'stop', fuel, [dial.join('\n')]), '@2', 'without a name'); const wide = [row('Jar', 'Hot', 'Cold', 'Time', 'More'), row('Pints', ...['hot ', 'cold ', '20 ', 'more '].map((w) => w.repeat(30).slice(0, 110)))].join('\n'); assert.equal(await after(wide, 'stop', [wide]), '@', 'a long row')
  // When the app has given the model the columns for such a question, the tables stand below in any case, and once. Another one has no place there: in 10 of 11 answers the model wrote some of its own. The
  // model gets no other number either, and one that is in none of these columns is not shown: at 9,000 feet it told 14 pounds, the last ones of a table that ends at 8,000.
  const ends = [both.join('\n').replace('Above 2,000 ft', '2,001 - 4,000 ft') + '\n*Quarts need 5 minutes more.\nIt holds 14 pounds of beans.'], on = async (asked, said, { page = beans, first = 'How do I can them?', size = 7 } = {}) => {
    const talk = [...canning(...meat), { role: 'assistant', content: 'Longer.' + take(canning(...meat)).block }, { role: 'user', content: first }, canning(...page)[1], { role: 'assistant', content: 'Wash them.' + take(canning(...page)).block }], told = app('page-tables.cjs').pick(talk, asked); ok(told, asked)
    const sent = [...talk, { role: 'user', content: asked }, { role: 'user', content: `<system-reminder>${told}</system-reminder>` }], { block, guard } = take(sent), out = (await through(guard, said.match(new RegExp(`[^]{1,${size}}`, 'g')))).join(''), again = take(canning(...page)).block
    assert.deepEqual([sent[2].content, sent[5].content], ['Longer.', 'Wash them.'], 'no other column'); ok(block.endsWith(again)); ok(out.endsWith(again), out); count += 3; return out.slice(0, -again.length)
  }
  const step = 'The numbers for this step stand in the table below.', high = 'One number here depends on the height above the sea. How many feet above the sea do you live?', past = 'There is no number for this height in the table "Dial gauge".', right = 'At 3,000 feet, quarts take 25 minutes at twelve pounds with a dial gauge, or at 15 pounds of pressure with a weighted one.'
  const tagged = '<table>\n<caption>Table 1. Dial gauge</caption>\n  <thead><tr><th>Jar</th><th>Time</th></tr></thead>\n<tbody>\n<tr><td>Quarts</td><td>25 min. Or more.</td></tr>\n</tbody>\n</table>'
  for (const said of [right, `${right}\n\n${tagged}`, `${right}\n\n${tagged.replaceAll('\n', '')}`, `${right}\n\n${few}`, `${right}\n\n**Weighted gauge**\n\n| Jar | All of it |\n|---|---|\n| Quarts | 25 min at 15 lb |\n`, `${right}\n\n${name1}${few}`, `${right}\n\n**Table 1. Dial gauge`]) for (const size of [1, 7, 5000]) assert.equal((await on('And for quarts at 3,000 feet?', said, { size })).trimEnd(), right, said)
  for (const [asked, said, want, more] of [
    ['And for quarts at 3,000 feet?', 'Use 11 pounds with a dial gauge. Weighted: 15 lb.', step + ' Weighted: 15 lb.'], ['And for quarts at 3,000 feet?', 'Use 2 pounds.', step], ['And for quarts at 9,000 feet?', 'Use 14 pounds with a dial gauge. Weighted: 15 lb. Or 10 lb.', past + ' Weighted: 15 lb.', { page: ends }], ['And for quarts at 9,000 feet?', `1. Use 15 pounds.\n\n${past}`, past + ' 1. Use 15 pounds.\n\n', { page: ends }], ['And for quarts at 9,000 feet?', `${past} Use 15 pounds.`, past + ' Use 15 pounds.', { page: ends }], ['And at 9,000 feet?', 'It is hot.', 'There is no number for this height in the table "\\[1\\] \\*Cans\\* of 2 lb". It is hot.', { page: [['[1] *Cans* of 2 lb', ends[0].split('\n').slice(2, 4)].flat().join('\n')] }],
    ['And for quarts?', 'They take 25 minutes. Use 11 to 12 pounds. The other one needs 10.5 psi.', 'They take 25 minutes. ' + high], ['And for quarts?', 'They take 30 minutes.', high],
    // What stands below such a table or in the person's own words is right as well, and a height is no advice.
    ['And for quarts at 3,000 feet?', 'Add five minutes. Above 2,000 or 5,000 feet it is 12 pounds.', , { page: ends }], ['Is 11 pounds enough?', 'No, 11 pounds are too little for your 9 pounds.', , { first: 'I live at 3,000 feet. How do I can 9 pounds of beans?' }],
    ['And for quarts at 1,000 feet?', 'Weighted gauge, sir.\nWeighted gauge: 10 lb.'], ['And at 1,000 feet?', 'Add 7.5 ml of it. Or add 5 ml.', 'Add 7.5 ml of it. ' + step, { page: ['| Jar | Salt | Up to 1,000 ft |\n| Pints | 1 ml | 7.5 |'] }],
  ]) assert.equal(await on(asked, said, more), want || said, said)
  const html = '<table>\n<tr><td>Wash the jars.</td></tr>\n</table>'; assert.equal((await told(html)).trimEnd(), html, 'the steps themselves can stand in one')
  // Somebody can have pasted a long list of numbers into the chat, and the guard looks at the person's words.
  const from1 = Date.now(), list = 'How do I can these? ' + '1, '.repeat(3e4); assert.equal(await on('And for quarts at 3,000 feet?', right, { first: list }), right); assert.equal(await told(right, { asked: list }), own); ok(Date.now() - from1 < 2000, `a long list takes ${Date.now() - from1} ms`)
  const plainly = [...canning(...beans), { role: 'assistant', content: 'Wash them.' + take(canning(...beans)).block }, { role: 'user', content: 'And for quarts?' }]; take(plainly); ok(plainly[2].content.includes(weighted[1]) && plainly[2].content.includes('Source: [Beans]'), 'without these columns it gets all of them')
  assert.equal((await through(take([...canning(...beans), { role: 'user', content: THERE }, { role: 'assistant', content: 'Twelve.' }, { role: 'user', content: 'Thanks' }]).guard, ['You are welcome.'])).join(''), 'You are welcome.', 'and not below the next answer'); count++
  // What can be none of it is shown while it is being written, because the voice tells it then.
  const live = async (page, ...pieces) => (await through(take([...canning(...page), { role: 'user', content: 'And?' }]).guard, pieces)).slice(0, pieces.length)
  assert.deepEqual(await live([dial.join('\n')], 'It', ' is.\n', '\n', '**Yes', '.**'), ['It', ' is.\n', '\n', '**Yes', '.**']); assert.deepEqual(await live(beans, 'Weighted', ' gauge\n', '\n', '15', ' lb.'), ['', '', '', 'Weighted gauge\n\n15', ' lb.']); assert.deepEqual(await live(beans, 'Weighted gauge\n', 'It is.\n', 'Yes'), ['', 'Weighted gauge\nIt is.\n', 'Yes'])
  const from = Date.now(), dots = ['Weighted gauge\n', ...' '.repeat(20000), ...'.'.repeat(40000), '\n', ...'|'.repeat(20000), '\n', 'x']; ok((await live(beans, ...dots)).join('') === dots.join(''), 'nothing is late'); ok(Date.now() - from < 3000, `${Date.now() - from} ms`); count += 60
  assert.deepEqual(turned('risk'), ['research_web', { action: 'fetch_url', url: forum }]); assert.deepEqual(turned(), ['web_fetch', { url: forum }]); count += 2
  console.log(`Safe steps: ${count} checks passed.`)
})().catch((e) => { console.error(e); process.exitCode = 1 })
