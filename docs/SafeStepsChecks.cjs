'use strict'
// Steps that can hurt somebody when one of them is wrong come only from people who answer for them, see runtime/python/fc_steps.py. The web is played here,
// so this holds without internet. Whether a question is such a one at all is checked in ThisPcChecks, and what the model is told then in TruthChecks.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict'), child = require('node:child_process'), { execFileSync } = child
const root = path.resolve(__dirname, '..'), app = (n) => require('../app/' + n), dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-steps-')))
process.on('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }) } catch {} })
const run = (code) => JSON.parse(execFileSync(app('platform-env.cjs').pythonBin(root), ['-B', '-c', `import sys, json; sys.path.insert(0, ${JSON.stringify(path.join(root, 'runtime', 'python'))}); import fc_steps as s\n${code}`], { cwd: dir, encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } }))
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
  assert.deepEqual(turned('risk'), ['research_web', { action: 'fetch_url', url: forum }]); assert.deepEqual(turned(), ['web_fetch', { url: forum }]); count += 2
  console.log(`Safe steps: ${count} checks passed.`)
})().catch((e) => { console.error(e); process.exitCode = 1 })
