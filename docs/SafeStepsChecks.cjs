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
  const { HEAD, HOLDS, BELOW, ALOUD, tables, note, take } = app('page-tables.cjs'), named = (...l) => tables(l.flat().join('\n')).map((x) => [x.name, x.rows.length, x.notes.length]), line = '|---|---|---|---|'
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
  // Without these numbers the real model still wrote "process at 10 psi" in 2 of 5 answers, for a canner that needs 11. The page's own words take the place of such a sentence, once.
  const { HEAD, take } = app('page-tables.cjs'), own = 'Adjust the lids and process as Table 1 or Table 2 says for your canner.', about = `About 14 pounds of beans fill a canner.\nBoil them for 5 minutes. Add \u00bd teaspoon of salt.\n${own}`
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
    ['Put 14 pounds of beans in it. Use 14 pounds pressure.', `Put 14 pounds of beans in it. ${own}`], ['Process at 1,001 to 6,000 feet', own], ['Use 14 PSI.', own], ['Use the tables below. Dial: 10 lb.', 'Use the tables below.'], ['Careful! Use 10 lb. Is it hot? Use 15 lb.', `Careful! ${own} Is it hot?`],
    // The number of a step stands in front of the first sentence that is left of it, and only there.
    ['8) Process at 10 lb!\n9) Process at 15 lb? Let it cool down. Open it.\nProcess at 15 lb. Be careful!', `8) ${own}\n9) Let it cool down. Open it.\n Be careful!`],
  ]) assert.equal(await told(answer), want, answer)
  for (const right of ['Never use another canner! It is unsafe.\n\n1. Boil them for five minutes, and use 14 pounds of them.\n2. At 3,000 feet the table below holds.\n3. Leave 1 inch of space and add 2 teaspoons of salt. ', 'Is it 2.5 inches? "Yes." It is']) assert.equal(await told(right), right, right)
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
  for (const [answer, want] of [[`Longer.\n\n${name1}${few}\n\nDone.`, 'Longer.\n\n\nDone.@'], [`Longer.\n\n${dial[0].replace('Time |', 'Time | Canner pressure (PSI) |')}\n${rule}---|\n${quarts}`, 'Longer.\n\n@'], [`  ${weighted[1]}\nIt is hot.`, 'It is hot.@'], [`${few}\n${name1}${few}\n`, '@'], [mine + name1 + few, mine + '@']]) assert.equal(await after(answer, 'stop', beans), want, answer)
  // Everything else stays as it is, with the name above it and with every row. Below the same head somebody can want other food, such as meat with its 75 minutes, a jar that needs more time than
  // the beans, or another unit. The table of the beans in its place would be wrong.
  for (const stays of [like(row('Quarts', '55 min', '11 lb', '12 lb')), like(row('Pints', '25 min', '11 lb', '12 lb')), like(quarts, row('Pints', '20 min', '76 kPa', '83 kPa')), like(row('Quarts', '25 min', '11 lb', '12 lb', '1 bar')), row('Pints', '55 min', '11 lb', '12 lb'), mine + weighted[1], `| Jar | Time | 0 - 2,000 ft | Litres | Cups |\n${rule}---|\n| Quarts | 25 min | 11 lb |`, '### Weighted gauge:\n25 minutes at 15 lb.', 'Weighted gauge: 15 lb.\nTable 1 shows it.\nTable 1. Dial gauge for quarts.', `It says: ${weighted[1]}`, 'Weighted gauge', ' ', '\n\n*\n'])
    for (const answer of [stays, `${name1}${stays}\n\nDone.`, `Look.\n\n${name1}${name1}${stays}`]) assert.equal(await after(answer, 'stop', beans), answer, answer)
  assert.equal(await after(`Look.\n${few}\n`, 'tool_calls', beans), 'Look.\n'); assert.equal(await after(`Look.\n${few}`, '', beans), 'Look.\n')
  // Each copy brings back the page it comes from, and where two pages hold the same row it is the last one.
  const pints = like(row('Pints', '75 min', '11 lb', '12 lb')), fuel = [['| Fuel | Hours |', '| Gas | 2 |'].join('\n'), 'Fuel']
  for (const [answer, want] of [[few, '@1'], [pints, '@2'], [`${few}\n\n${pints}`, '\n@1@2'], [like(row('Pints', '11 lb', '12 lb')), '@2'], ['Longer.', 'Longer.']]) assert.equal(await after(answer, 'stop', beans, meat, fuel), want, answer)
  assert.equal(await after('   ' + few, 'stop', fuel, [dial.join('\n')]), '@2', 'without a name'); const wide = [row('Jar', 'Hot', 'Cold', 'Time', 'More'), row('Pints', ...['hot ', 'cold ', '20 ', 'more '].map((w) => w.repeat(30).slice(0, 110)))].join('\n'); assert.equal(await after(wide, 'stop', [wide]), '@', 'a long row')
  // What can be none of it is shown while it is being written, because the voice tells it then.
  const live = async (page, ...pieces) => (await through(take([...canning(...page), { role: 'user', content: 'And?' }]).guard, pieces)).slice(0, pieces.length)
  assert.deepEqual(await live([dial.join('\n')], 'It', ' is.\n', '\n', '**Yes', '.**'), ['It', ' is.\n', '\n', '**Yes', '.**']); assert.deepEqual(await live(beans, 'Weighted', ' gauge\n', '\n', '15', ' lb.'), ['', '', '', 'Weighted gauge\n\n15', ' lb.']); assert.deepEqual(await live(beans, 'Weighted gauge\n', 'It is.\n', 'Yes'), ['', 'Weighted gauge\nIt is.\n', 'Yes'])
  const from = Date.now(), dots = ['Weighted gauge\n', ...' '.repeat(20000), ...'.'.repeat(40000), '\n', ...'|'.repeat(20000), '\n', 'x']; ok((await live(beans, ...dots)).join('') === dots.join(''), 'nothing is late'); ok(Date.now() - from < 3000, `${Date.now() - from} ms`); count += 60
  assert.deepEqual(turned('risk'), ['research_web', { action: 'fetch_url', url: forum }]); assert.deepEqual(turned(), ['web_fetch', { url: forum }]); count += 2
  console.log(`Safe steps: ${count} checks passed.`)
})().catch((e) => { console.error(e); process.exitCode = 1 })
