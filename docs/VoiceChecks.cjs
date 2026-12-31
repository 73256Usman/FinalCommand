'use strict'
// The voice: nothing of it is there while it is off, what it hears, what it says, and that it always makes room.
// The parts that need the downloaded models run only where models/voice is filled.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), http = require('node:http')
const root = path.resolve(__dirname, '..'), at = (...p) => path.join(root, 'app', 'voice', ...p), read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8')
const S = require(at('spoken.cjs')), words = require(at('words.cjs')), { Parts, list, needed } = require(at('parts.cjs')), { Pace } = require(at('pace.cjs')), { Voice } = require(at('index.cjs'))
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), pass = (t) => console.log('PASS ' + t)
const until = async (f, ms = 5000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(10)) if (f()) return; assert.fail('it never came: ' + f) }
;(async () => {
  // ---- off means off
  const start = require('../app/start-options.cjs')(), host = read('app', 'host.cjs'), desk = read('app', 'voice', 'desk.cjs'), preload = read('app', 'workspace-preload.cjs')
  assert.equal(start.voice, false)
  assert.match(desk, /async function sync\(\) \{\s*if \(!options\.voice && !voice\) return/)
  assert.ok(desk.indexOf("require('./index.cjs')") > desk.indexOf('const make = () =>'), 'the voice is only loaded when somebody wants it')
  assert.match(preload, /!voice\?\.on \? 'Talk instead of typing'/); assert.match(desk, /if \(voice\?\.ready\) void voice\.talk\(\); else host\.win\.webContents\.send\('fc-panel', 'voice'\)/, 'the button leads to the page while it is off')
  assert.doesNotMatch(read('app', 'provider.cjs'), /\bvoice\b/i, 'the model is told nothing about it')
  for (const k of Object.keys(start).filter((k) => /^voice/.test(k))) assert.match(desk, new RegExp(`CHOICES = \\[[^\\]]*'${k}'`), k + ' is not kept')
  pass('while the voice is off nothing of it is loaded or told to the model, and the button opens its page')
  assert.match(host, /wc\.session\.setPermissionRequestHandler\(\(_w, _p, cb\) => cb\(false\)\)/, 'the chat page itself never gets the microphone')
  assert.match(desk, /e\.sender === wc && e\.senderFrame === wc\.mainFrame/); assert.match(desk, /includes\('video'\)/); assert.match(desk, /cancel: !\/\^\(\?:file\|blob\|devtools\):\//)
  assert.match(host, /ipcMain\.on\('fc-voice', \(e, what\) => \{\s*if \(view && e\.sender === view\.webContents && e\.senderFrame === e\.sender\.mainFrame\)/)
  pass('only the hidden page has the microphone, and it reaches no network')

  // ---- the name
  for (const n of ['Alfred', 'Jo', "O'Neil", 'José', 'Mary Ann']) assert.ok(words.usable(n), n)
  for (const n of ['', 'A', '<b>x</b>', 'R2D2', 'x'.repeat(25), 'Al\nfred;', '../../x']) assert.ok(!words.usable(n), n)
  for (const [said, want] of [['Hey Alfred, what time is it?', 'what time is it?'], ['Hey Alfred.', ''], ['Hey, Alfred open the door', 'open the door'], ['Alfred stop', 'stop'], ['Hey Elfred, stop.', 'stop.'], ['is there a red car', 'is there a red car'], ['What is Alfred Hitchcock known for?', 'What is Alfred Hitchcock known for?']]) assert.equal(words.withoutName(said, 'Alfred'), want)
  for (const t of ['Hey Alfred.', 'Hey, Alfred, what time is it?', 'Alfred?', 'Alfred, open Chrome.', 'Hey Al Fred', 'Hey Alphas, are you there?']) assert.equal(words.called(t, 'Alfred'), 2, t)
  for (const t of ['She made Alfredo sauce.', 'Alfredo sauce is good.', 'Hey, all red cars are fast.', 'Alfred Hitchcock made films.', 'Hey all, friends are coming.', 'I met Alfred.', 'Hey, are you alright?', '']) assert.ok(words.called(t, 'Alfred') < 2, t)
  assert.ok(words.called('Hey Max, stop', 'Max') && words.called('Hey Matt', 'Max') < 2 && words.called('Hey Mary Ann', 'Mary Ann'))
  assert.equal(words.withoutName('Hey Alphas, can you hear me?', 'Alfred'), 'can you hear me?')
  assert.equal(words.withoutName('Hey Mary Ann, call the bank', 'Mary Ann'), 'call the bank')
  // Speech to text writes a name the way it sounds. Real spellings of it, from the test recordings.
  for (const [name, all] of Object.entries({ Faraz: ['Hey Pharaohs, what time is it?', 'Hey Farrows.', 'Hey Ferraz, open my mail'], Priya: ['Hypria.', 'Haypriya, what is new?'], Zoe: ['Hayzoe.'], Tarun: ['Hitaroon', 'He Taroon, remind me'], Chidi: ['HED', 'Hey GD, what time is it?'], Kai: ['Heikai.'], Usman: ['Hey Osman, open Chrome.'] })) for (const t of all) assert.equal(words.called(t, name), 2, `${name}: ${t}`)
  for (const name of ['Alfred', 'Faraz', 'Priya', 'Usman', 'Chidi', 'Zoe']) for (const t of ['Hey, can you help me?', 'Hey guys, dinner is ready.', 'Okay, so what do we do?', 'He said that it works.', 'And then we left.', 'Hey Jarvis, stop.', 'Hello, how are you?']) assert.ok(words.called(t, name) < 2, `${name}: ${t}`)
  assert.equal(words.withoutName('Hypria, what is new?', 'Priya'), 'what is new?'); assert.equal(words.since('and then he said okay Hey Faraz, open Chrome.', 'Faraz'), 'Hey Faraz, open Chrome.')
  // A name that nobody could guess from its letters is known by what was written when it was said.
  assert.ok(words.called('Hey Wakeen, open Chrome.', 'Joaquin') < 2); assert.equal(words.called('Hey Wakeen, open Chrome.', 'Joaquin', ['wakeen']), 2); assert.equal(words.withoutName('Hey Wakeen, open Chrome.', 'Joaquin', ['wakeen']), 'open Chrome.')
  assert.equal(words.withoutName('Hey Hassan. Hey Hassan, what is the weather?', 'Hassan'), 'what is the weather?', 'called twice')
  // The first request on a real PC came as "Ferrars, can you open YouTube": the name without its greeting.
  for (const t of ['Ferrars, can you open YouTube', 'For us, can you open YouTube', 'Ferris can you open YouTube', 'Faraz can you open YouTube']) assert.equal(words.withoutName(t, 'Faraz', [], true), 'can you open YouTube', t)
  for (const t of ['Ferrars, can you open YouTube', 'For us, can you open YouTube', 'Ferris, can you open YouTube']) assert.equal(words.withoutName(t, 'Faraz'), 'can you open YouTube', t)
  for (const [t, name] of [['Ferrars', 'Faraz'], ['Ferraris are fast cars.', 'Faraz'], ['Paris, what is the weather there?', 'Faraz'], ['For work, write a letter', 'Faraz'], ['On Friday, remind me of the call', 'Friday'], ['Now, open Chrome', 'Nova'], ['At home, the lamp is broken', 'Art']]) assert.equal(words.withoutName(t, name), t)
  assert.equal(words.called('Ferrars, can you open YouTube', 'Faraz'), 0, 'without a greeting only the name itself wakes')
  for (const [t, name, want] of [['Hey Shivan.', 'Siobhan', 'shivan'], ['HayPria', 'Priya', 'pria'], ['Hey there.', 'Priya', ''], ['Hey call me.', 'Kwame', ''], ['Hey Priya.', 'Priya', ''], ['', 'Priya', ''], ['Hey you know what I mean today', 'Priya', '']]) assert.equal(words.spelling(t, name), want, t)
  pass('every usable name is heard and taken off, and everything else is refused')
  for (const t of ['Stop.', 'never mind', 'Please be quiet', "That's all."]) assert.ok(S.enough(t), t)
  for (const t of ['Stop the server', 'cancel my meeting', 'nothing works on this PC']) assert.ok(!S.enough(t), t)
  for (const t of ['I was thinking that maybe.', 'I was wondering', 'What is the weather in', 'open the', 'and', 'tell me', 'Hey,', 'in?', '']) assert.ok(S.unfinished(t), t)
  for (const t of ['What time is it?', 'Open my downloads folder.', 'yes']) assert.ok(!S.unfinished(t), t)
  const long = S.patience
  assert.ok(long('What time is it?', 0.95) < long('What time is it?', 0.2) && long('What time is it?', 0.2) < long('What is the weather in', 0.2)); assert.ok(long('What time is it?', 0.95) <= 0.7 && long('Okay.', 0.99) > 1 && long('tell me', 0.1) >= 2)
  assert.ok(long('What time is it?') < long('open the'), 'without the tone the words decide alone')
  pass('a request is over when it is over, and "stop" is never sent')

  // ---- what is said
  const answer = '**Drive C:** has 9 GB free of 476 GB (2%).\n\n```js\nlet secret = 5\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nMr. Holm said version 3.5 is from [the page](https://www.example.com/a/b?c=1). \u{1F600}\n\n- `report_final.docx`\n- second'
  const plain = S.sayable(answer)
  assert.doesNotMatch(plain, /[*`|#_\u{1F600}]|https?:|secret|---/u); assert.match(plain, /the page/)
  assert.deepEqual(S.sentences('Mr. Holm has version 3.5. It works! e.g. here\nNext'), ['Mr. Holm has version 3.5.', 'It works!', 'e.g. here', 'Next'])
  for (const t of ['The U.S. economy grew.', 'On Dec. 31 at 5 p.m. you land in Paris.', 'Acme Inc. is late.', 'Well... that is all.', 'Ask Dr. Hahn, Jr. about it.', 'It weighs 5 lb. or more.']) { assert.deepEqual(S.sentences(t), [t]); assert.deepEqual(S.sentences(`${t} Then call them.`), [t, 'Then call them.']) }
  assert.ok(S.pieces('word, '.repeat(200) + 'end.').every((p) => p.length <= 241)); assert.equal(S.pieces('word, '.repeat(200) + 'end.').join(' ').replace(/ /g, ''), ('word, '.repeat(200) + 'end.').replace(/ /g, ''))
  // The sign of a quote is none to be read, and "> 100 files" means more than a hundred.
  for (const [t, want] of [['> **Not confirmed:** the last command failed.', 'Not confirmed: the last command failed.'], ['He wrote:\n\n> Be yourself.\n> > Always.', 'He wrote:\nBe yourself.\nAlways.'], ['> - Milk\n> - Tea', 'Milk.\nTea'], ['> 100 files were found.', '> 100 files were found.'], ['That is a > b.', 'That is a > b.']]) assert.equal(S.sayable(t).replace(/\n+/g, '\n'), want, t)
  pass('code, tables, links and marks are never read out')
  const q = 'how is my PC', a = 'Drive C: has 9 GB free of 1,476 GB. CPU 12%, 48 °C. It cost $450. Anna wrote it on December 30. 2.37 million rows, twenty-five files, at 14:05.'
  const good = ['You have 9 GB free.', 'It has 1476 GB.', 'The CPU is at 12 percent and 48 degrees.', "I'd say 450 dollars is fine.", 'Anna did it on December 30.', 'About 2.4 million rows.', 'There are 25 files.', 'At 14:05, three things happened.', "Well, Alfred isn't sure."]
  for (const s of good) assert.equal(S.checked(s, q, a, 'Alfred').lost, 0, s)
  for (const s of ['You have 10 GB free.', 'The CPU is at 12 degrees.', 'It cost 45 dollars.', 'I asked Peter about it.', 'There are forty files.', 'It was at 14:06.', 'That is 9 percent.']) assert.equal(S.checked(s, q, a, 'Alfred').lost, 1, s)
  pass('a number, unit or name that is not in the answer is never said')
  for (const [t, want] of [['Highs of 31\u00b0F, 12% rain.', 'Highs of 31 degrees, 12 percent rain.'], ['It cost $450, or $1.2 million.', 'It cost 450 dollars, or 1.2 million dollars.'], ['Drive C: has 1 GB of 476 GB.', 'Drive C has 1 gigabyte of 476 gigabytes.'], ['Look at cart.py and/or example.com.', 'Look at cart dot py or example dot com.'], ['He left.then 5-10% at 14:05, version 3.5', 'He left.then 5 to 10 percent at 14:05, version 3.5'], ['Salt & pepper', 'Salt and pepper'], ['It has two hundred and zero-six bones, at zero degrees.', 'It has two hundred and six bones, at zero degrees.'], ['I made C:\\Users\\Jo Doe\\Desktop\\notes.txt and /home/jo/a/Notes for you.', 'I made notes dot txt and Notes for you.'], ['It is in C:\\Temp now, 1/2 done.', 'It is in Temp now, 1/2 done.']]) assert.equal(S.aloud(t), want)
  pass('signs are written out before the voice reads them')
  for (const [t, want = t] of [['Call 911 or 9-1-1 now.', 'Call nine one one or nine one one now.'], ['Call Poison Control at 1-800-222-1222.', 'Call Poison Control at one, eight zero zero, two two two, one two two two.'], ['Dial 112, or ring 0800 111 999 for gas.', 'Dial one one two, or ring zero eight zero zero, one one one, nine nine nine for gas.'], ['The Porsche 911 has 911 parts.'], ['Only if a doctor or a 911 operator says so.', 'Only if a doctor or a nine one one operator says so.'], ['On 2026-12-30 it rose by 911%, a call later to 476 000 000.', 'On 2026-12-30 it rose by 911 percent, a call later to 476 000 000.'], ['It costs $1,200 and answers at 192.168.100.100.', 'It costs 1,200 dollars and answers at 192.168.100.100.']]) assert.equal(S.pieces(t).join(' '), want)
  pass('a number to call is said digit by digit')
  const tell = (ask, more = {}) => S.spoken({ question: q, answer: a, name: 'Alfred', style: 'butler', ask, ...more })
  let seen
  assert.equal(await tell(async (m) => { seen = m; return '"You have 9 GB free, which is not much."' }), 'You have 9 GB free, which is not much.')
  assert.match(seen[0].content, /You are Alfred/); assert.ok(seen.at(-1).content.includes(a) && seen.at(-1).content.includes(q))
  assert.match(await tell(async () => 'You have 9 GB free. Peter has 77.'), /^You have 9 GB free\. The exact details are on your screen\.$/)
  for (const bad of [async () => { throw Error('busy') }, async () => '', async () => '77. 88. 99.', async () => 'word '.repeat(300)]) assert.match(await tell(bad), /^Drive C: has 9 GB free/)
  await assert.rejects(tell(async () => { throw new DOMException('x', 'AbortError') }))
  assert.equal(await tell(async () => 'x', { answer: '' }), ''); assert.match(S.opening('```\ncode\n```'), /on your screen/); assert.match(S.opening('One. '.repeat(100)), /The rest is on your screen\.$/)
  assert.ok(S.opening('a '.repeat(500)).split(' ').length < 70)
  assert.ok((await (async () => { let n; await tell(async (m) => { n = m.at(-1).content.length; return 'Done.' }, { answer: 'x'.repeat(100000) }); return n })()) < 8000)
  // ---- the manner
  const M = require(at('manner.cjs')), say = (t, c = 'sir', style = 'butler') => M.address(t, style, c, S.sentences)
  assert.equal(say('The folder is ready. It is on the desktop.'), 'The folder is ready, sir. It is on the desktop.')
  assert.equal(say('Good evening, sir. It is done, sir. Anything else, sir?'), 'Good evening, sir. It is done. Anything else?')
  assert.equal(say('Sir, the tests failed. Shall I look, sir?'), 'Sir, the tests failed. Shall I look?')
  assert.equal(say('It is done.', ''), 'It is done.'); assert.equal(say('It is done.', 'sir', 'facts'), 'It is done.'); assert.equal(say('All set.', "ma'am"), "All set, ma'am.")
  for (const [x, y] of [['Sir', 'sir'], ['  Master Wayne ', 'Master Wayne'], ["Ma\u2019am", "ma'am"], ['', ''], ['<b>', ''], ['x'.repeat(30), '']]) assert.equal(M.call(x), y, x)
  assert.ok(M.fits('') && M.fits('boss') && !M.fits('a"b') && !M.fits('{n}'))
  for (const style of Object.keys(M.LINES)) for (const kind of Object.keys(M.LINES.butler)) for (let k = 0; k < 8; k++) { const t = M.line(kind, { style, call: 'sir', n: 'Alfred' }); assert.ok(!/[{}]|undefined|,,/.test(t), t); assert.ok(['look', 'wait', 'still'].includes(kind) && style === 'facts' ? !t : t, style + ' ' + kind) }
  assert.ok(new Set(Array.from({ length: 4 }, () => M.line('opened', { style: 'butler', n: 'Spotify' }))).size > 1, 'he does not say the same words each time')
  assert.match(await S.spoken({ question: 'open spotify', answer: 'Opened Spotify.', name: 'Alfred', style: 'butler', call: 'sir', ask: () => assert.fail('no model is needed for this') }), /Spotify/)
  assert.match(await S.spoken({ question: q, answer: 'The folder is ready.', name: 'Alfred', style: 'butler', call: 'sir', ask: async () => { throw Error('busy') } }), /^The folder is ready, sir\.$/, 'also without the model')
  assert.equal(S.checked('It is ready. That is a little more than a third of it.', 'q', 'It is ready.', 'Alfred').text, 'It is ready.', 'no sum of its own')
  assert.ok(S.system('Alfred', 'butler', 'sir').includes('"sir"') && !S.system('Alfred', 'facts', 'sir').includes('"sir"'))
  const joined = S.pieces('One is here. Two is there. '.repeat(20), 200); assert.ok(joined.length < 5 && joined.every((x) => x.length <= 230), 'sentences are spoken together'); assert.equal(joined.join(' ').split('One').length, 21)
  assert.equal(S.pieces('One is here. Two is there.').length, 2)
  // The natural voice can make about thirty seconds of sound in one go. Numbers take longer to say than letters.
  assert.equal(S.size('It is 7.'), 11); assert.ok(S.LONG >= 250 && S.LONG <= 320)
  for (const t of ['The total is $4,318,250.75 for 2,140,310 people in 2024. '.repeat(12), 'A sentence without any number in it stands here. '.repeat(20)]) assert.ok(S.pieces(t, S.LONG).every((x) => S.size(x) <= S.LONG + 60), 'no piece is longer than what fits')
  pass('it has manners, calls the person what they want, and speaks whole answers in one go')
  pass('without the model, or when it says something odd, the answer itself is read')

  // ---- faster and slower
  const tone = Float32Array.from({ length: 48000 }, (_, i) => Math.sin((i * 2 * Math.PI * 200) / 24000) * 0.5)
  for (const speed of [0.9, 1, 1.1, 1.2]) {
    const p = new Pace(speed), out = []
    for (let i = 0; i < tone.length; i += 7001) out.push(...p.push(tone.slice(i, i + 7001)))
    out.push(...p.end())
    assert.ok(Math.abs(out.length - tone.length / speed) < 2400, `${speed}: ${out.length}`)
    let cross = 0
    for (let i = 4801; i < out.length - 4800; i++) if (out[i - 1] < 0 && out[i] >= 0) cross++
    assert.ok(Math.abs(cross / ((out.length - 9600) / 24000) - 200) < 4, 'the pitch changed at ' + speed)
    assert.ok(out.every((x) => Math.abs(x) <= 0.56))
  }
  pass('another speed keeps the voice as high as it was')
  // A word that stops in the middle of its sound fades away. A sound that ended by itself stays as it is.
  for (const speed of [1, 1.1]) for (const [cut, more] of [[true, 1920], [false, 0]]) {
    const p = new Pace(speed), x = tone.map((y, i) => (cut ? y : y * Math.min(1, Math.max(0, (46000 - i) / 9600)))), out = [...p.push(x), ...p.end()]
    assert.ok(Math.abs(out.length - (48000 + more) / speed) < (speed === 1 ? 1 : 1000), `${speed} ${cut} ${out.length}`)
    assert.ok(Math.max(...out.slice(-120).map(Math.abs)) < 0.02, 'it ends quietly')
    for (let i = out.length - 3000; i < out.length; i++) assert.ok(Math.abs(out[i] - out[i - 1]) < 0.05, 'no click')
  }
  pass('the last word is never cut off')

  // ---- downloads
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-voice-')), body = crypto.randomBytes(300000)
  for (const p of Object.values(list)) for (const f of p.files) { assert.match(f.url, /^https:\/\/(?:github\.com|huggingface\.co|files\.pythonhosted\.org)\//); assert.match(f.sha256, /^[a-f0-9]{64}$/); assert.ok(f.size > 1000 && (f.as || f.unpack)); if (f.as) assert.ok(!f.as.includes('..')) }
  assert.ok(!needed(false).includes('main') && needed(true).includes('main'))
  const old = { ...list }
  for (const k of Object.keys(list)) delete list[k]
  const file = (as, data = body) => ({ url: 'https://x.test/' + as, as, size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') })
  Object.assign(list, { name: { label: 'A', files: [file('a.bin'), file('b.bin', body.subarray(0, 5000))] }, main: { label: 'M', files: [file('m.bin')] } })
  let cut = true, asked = []
  const get = async (url, { headers }) => {
    asked.push([url.slice(-5), headers.range || ''])
    const all = url.endsWith('b.bin') ? body.subarray(0, 5000) : body, from = Number(/(\d+)-/.exec(headers.range || '')?.[1] || 0), part = all.subarray(from)
    const give = async function* () { yield part.subarray(0, 100000); if (cut && url.endsWith('a.bin')) { cut = false; throw Error('reset') } yield part.subarray(100000) }
    return { status: from ? 206 : 200, body: give() }
  }
  const p = new Parts(path.join(dir, 'voice'), { get, free: async () => 9e9, pause: 5 }), told = []
  assert.equal(p.size(false), 305000); assert.equal(p.all(false), false)
  await p.fetch(false, undefined, (x) => told.push(x.done))
  assert.ok(p.all(false) && !p.all(true)); assert.deepEqual(asked, [['a.bin', ''], ['a.bin', 'bytes=100000-'], ['b.bin', '']]); assert.equal(told.at(-1), 305000)
  asked = []; await p.fetch(false); assert.equal(asked.length, 0, 'what is here is not fetched again')
  list.name.files[1].sha256 = 'f'.repeat(64); assert.equal(p.ready('name'), false, 'a part that changed is fetched again')
  await assert.rejects(p.fetch(false), /damaged twice/); assert.equal(asked.filter(([n]) => n === 'b.bin').length, 2)
  await assert.rejects(new Parts(path.join(dir, 'full'), { get, free: async () => 2.0001e9 }).fetch(false), /free up/)
  // Packed parts: the outermost folder is left out, and nothing gets beside the folder.
  const python = require('../app/platform-env.cjs').pythonBin(root), tarball = path.join(dir, 't.bz2')
  if (python && fs.existsSync(python)) {
    require('node:child_process').execFileSync(python, ['-c', `import tarfile,io,sys
t=tarfile.open(sys.argv[1],'w:bz2')
for n in ['top/a.txt','top/sub/b.txt','top/../../bad.txt']:
    i=tarfile.TarInfo(n); i.size=2; t.addfile(i,io.BytesIO(b'hi'))
t.close()`, tarball])
    const packed = fs.readFileSync(tarball), give = async () => ({ status: 200, body: (async function* () { yield packed })() })
    delete list.main; list.name = { label: 'T', files: [{ url: 'https://x.test/t', size: packed.length, sha256: crypto.createHash('sha256').update(packed).digest('hex'), unpack: 'tar' }] }
    await assert.rejects(new Parts(path.join(dir, 'tar'), { get: give, free: async () => 9e9, python }).fetch(false), /could not be unpacked/)
    assert.equal(fs.readFileSync(path.join(dir, 'tar', 'name', 'sub', 'b.txt'), 'utf8'), 'hi'); assert.ok(!fs.existsSync(path.join(dir, 'bad.txt')) && !fs.existsSync(path.join(dir, 'tar', 'bad.txt')))
  }
  const stop = new AbortController(); stop.abort(); await assert.rejects(new Parts(path.join(dir, 'stop'), { get, free: async () => 9e9 }).fetch(false, stop.signal))
  for (const k of Object.keys(list)) delete list[k]
  Object.assign(list, old)
  pass('downloads are checked, go on where they were, and never fill the drive')

  // ---- a talk, with helpers that only pretend
  const make = ({ options: own, ...more } = {}) => {
    const log = [], options = { ...start, voice: true, voiceKind: 'Hugh', ...own }, parts = { at: (id) => path.join(dir, id), all: () => true, size: () => 0, fetch: async () => {}, drop() {} }
    const v = new Voice({ root: dir, dir, temp: dir, node: '', python: '', engine: '', options, parts, tell: (s) => log.push(['phase', s.phase]), note: (t) => log.push(['note', t]), put: async (t) => (log.push(['put', t]), { sid: 's1' }), answer: async () => 'Done. The folder is on your desktop.', ask: async () => { throw Error('no') }, page: async (from) => { v.from = from; return { send: (m) => log.push(['page', m.do, m]), close: () => log.push(['page', 'close']) } }, ...more })
    v.listen = async () => { v.ear = { connected: true, kill() {}, send: (m) => log.push(['ear', Object.keys(m)[0], m]) }; v.hears = true }
    v.write = async () => v.text || 'Make a folder on my desktop.'
    v.writer = async () => {}
    if (!own?.voiceName) v.learn = async () => {}
    v.light = () => ({ load: async () => {}, say: async (t, who) => (log.push(['say', t, who]), { rate: 24000, pcm: Buffer.alloc(4800) }) })
    v.log = log
    return v
  }
  const last = (v, kind) => v.log.findLast((x) => x[0] === kind)
  let v = make()
  await v.sync(); assert.ok(v.ear && last(v, 'page')[2].mic, 'with the name on, the microphone is open')
  await v.heard({ what: 'wake' }); assert.equal(v.phase, 'listening'); assert.deepEqual(last(v, 'ear')[2], { open: 'name' })
  v.text = 'Hey Alfred, make a folder on my desktop.'
  await v.heard({ what: 'pause', sound: Buffer.alloc(100), part: 1, why: 'name' }); { const m = last(v, 'ear')[2]; assert.ok(m.ends === 1 && m.after > 0 && m.after < 1.2) } assert.equal(v.words, 'make', 'the words come one after the other'); await until(() => v.words === 'make a folder on my desktop.')
  await v.heard({ what: 'said', sound: Buffer.alloc(100), part: 1, why: 'name' }); assert.equal(last(v, 'put')[1], 'make a folder on my desktop.'); assert.equal(v.phase, 'thinking'); assert.deepEqual(last(v, 'ear')[2], { open: 'on' }, 'the person can still add something')
  v.event('start', 's1'); v.event('complete', 'other'); await wait(20); assert.ok(!last(v, 'say'), 'only the spoken request is answered aloud')
  v.event('complete', 's1'); await until(() => last(v, 'page')?.[1] === 'last'); assert.deepEqual(v.log.filter((x) => x[0] === 'say').map((x) => x.slice(1)), [['Done, sir.', 'Hugh'], ['The folder is on your desktop.', 'Hugh']])
  v.from('playing', v.turn); assert.equal(v.phase, 'speaking'); v.from('ended', v.turn); assert.equal(v.phase, 'listening'); assert.deepEqual(last(v, 'ear')[2], { open: 'again' }, 'the talk goes on without the name'); await v.heard({ what: 'nothing', why: 'again' }); assert.equal(v.phase, 'idle')
  v.log.length = 0; v.event('complete', 's1'); await wait(20); assert.ok(!last(v, 'say'), 'an answer is told once')
  // Heard from across the room: the first words of somebody who begins to talk are written down, and the name stands in front.
  const wake = v; v = make(); await v.sync(); v.sharp = () => true; v.text = 'I met Alfred.'; await v.heard({ what: 'maybe', sound: Buffer.alloc(9), from: 3 }); assert.equal(v.phase, 'idle')
  v.text = 'Hey Alfred, open Chrome.'; await v.heard({ what: 'maybe', sound: Buffer.alloc(9), from: 7 }); assert.equal(v.phase, 'listening'); assert.deepEqual(last(v, 'ear')[2], { open: 'name', from: 7, more: true })
  v.text = 'Hey Alfred.'; await v.heard({ what: 'pause', sound: Buffer.alloc(100), part: 2, why: 'name' }); assert.deepEqual(last(v, 'ear')[2], { empty: 2 }, 'after the name alone the ear waits for the request')
  for (const [t, want] of [['Hey Alfred, uh', ''], ['Hail Red', ''], ['Hey Alfred, stop', 'stop'], ['Hey Alfred, open Chrome.', 'open Chrome.']]) { v.text = t; assert.equal(await v.request(Buffer.alloc(100), 'name'), want, t) }
  v.stop(); await v.talk(); v.text = 'Hey Alfred.'; v.log.length = 0; await v.heard({ what: 'said', sound: Buffer.alloc(100), part: 1, why: 'button' }); assert.ok(!last(v, 'put'), 'the name alone is never sent'); assert.equal(v.phase, 'listening'); assert.deepEqual(last(v, 'ear')[2], { open: 'more' }); v.close(); v = wake
  pass('a spoken request is written, sent and answered aloud once')
  // The hint of the detector can come after the ear is open. When the person stops then, the same call must not open it again.
  { let talks = false
    const { Listener } = require('../app/voice/listen.cjs'), seen = [], keys = [], l = Object.create(Listener.prototype)
    const spot = { isReady: () => keys.length > 0, decode() {}, getResult: () => ({ keyword: keys.shift() }), reset() {} }
    Object.assign(l, { on: (what) => seen.push(what), mode: 'idle', spots: [{ spot, stream: { acceptWaveform() {} } }], old: [], oldLength: 0, rest: new Float32Array(0), clock: 9, loud: 0.02, began: 0, voiceAt: 0, nearAt: -9, nearAsk: 0, asked: 2, vad: { acceptWaveform() {}, isEmpty: () => true, isDetected: () => talks, reset() {} } })
    const feed = (n) => { while (n--) l.feed(new Float32Array(1600)) }
    l.open('name'); keys.push('NEAR'); feed(9); l.shut(); feed(8); assert.ok(!seen.includes('maybe'), 'a call that was stopped stays stopped')
    talks = true; feed(20); seen.length = 0; keys.push('NEAR'); feed(5); assert.ok(seen.includes('maybe'), 'a new call is looked at')
    // The microphone hears the voice all the time, so there is no pause before a person who talks over it. The last seconds are looked at again and again.
    const looks = []; l.on = (what, m) => what === 'aside' && looks.push([l.clock - m.from, m.samples.length / 16000]); l.talking(true); feed(100); assert.ok(looks.length >= 10 && looks.length <= 14, `${looks.length} looks`); assert.ok(looks.every(([from, long]) => from < 3.8 && long < 4)) }
  // The words while somebody talks, a long request that is written in parts, and music that never stops.
  { const w = make(); await w.sync(); await w.talk(); const say = (what, text, sec, more) => { w.text = text; w.breath = 0; return w.heard({ what, sound: Buffer.alloc(sec * 32000), why: 'button', cuts: 0, ...more }) }
    await say('sofar', 'Write a', 1); await until(() => w.words === 'Write'); await say('sofar', 'Write a letter to', 2); assert.equal(w.words, 'Write a', 'the next word at once, the others behind it, and the last one when it is sure'); await until(() => w.words === 'Write a letter'); await say('sofar', 'Write a letter to', 3); await until(() => w.words === 'Write a letter to')
    await say('pause', 'Write a letter to Anna.', 12, { part: 5 }); assert.deepEqual(last(w, 'ear')[2], { cut: 5 }); await say('sofar', 'Write a letter to', 11); await until(() => w.words === 'Write a letter to Anna.')
    await say('sofar', 'Tell her that I', 1, { cuts: 1 }); await until(() => w.words === 'Write a letter to Anna. Tell her that')
    await say('said', 'Tell her that I am late.', 2, { part: 9, cuts: 1 }); assert.equal(last(w, 'put')[1], 'Write a letter to Anna. Tell her that I am late.')
    await w.talk(); await say('sofar', 'la la', 1); await say('sofar', 'la la', 3); assert.ok(!last(w, 'ear')[2].finish); await say('sofar', 'la la', 6); assert.deepEqual(last(w, 'ear')[2], { finish: true }); w.close() }
  assert.equal(words.joined('I would like to write a letter to my friend', 'uld a letter to my friend Anna.'), 'I would like to write a letter to my friend Anna.'); assert.equal(words.joined('One two', 'Something else here'), '')
  pass('the words are shown while they are said, a long request loses nothing, and music does not keep the microphone')
  // A new name: the light voices say it, and what is written then counts as the name. The person can teach it as well.
  { let saved = 0; const w = make({ options: { voiceName: 'Siobhan' }, save: () => saved++ }); w.sharp = () => true; w.text = 'Hey Shivan.'; await w.sync(); await until(() => saved); assert.equal(w.options.voiceSounds, 'Siobhan:shivan'); assert.deepEqual(w.also, ['shivan'])
    await w.teach(); assert.equal(w.state().teaching, 3); w.text = 'Hey Shovon.'; for (let i = 3; i; i--) { assert.equal(w.state().teaching, i); await w.heard({ what: 'said', sound: Buffer.alloc(9), part: i, why: 'button' }) }
    assert.deepEqual(w.also, ['shovon', 'shivan']); assert.ok(!last(w, 'put'), 'teaching sends nothing'); assert.equal(w.phase, 'idle'); w.options.voiceName = 'Alfred'; assert.deepEqual(w.also, [], 'another name begins anew'); w.close() }
  pass('a new name is learned by its sound')
  v.log.length = 0; await v.get(); assert.match(last(v, 'note')[1], /^Alfred is ready\. Say "Hey Alfred"/)
  // Stopping, talking over it, and saying never mind.
  v.lastWake = 0; await v.heard({ what: 'wake' }); await v.heard({ what: 'said', sound: Buffer.alloc(100), part: 2, why: 'name' }); v.event('complete', 's1'); await until(() => last(v, 'page')?.[1] === 'last')
  v.from('playing', v.turn); const turn = v.turn; v.lastWake = 0; await v.heard({ what: 'stop' }); assert.equal(v.phase, 'idle'); assert.ok(v.turn > turn); assert.ok(v.log.some((x) => x[1] === 'hush' && x[2].turn === v.turn))
  v.from('ended', turn); v.from('playing', turn); assert.equal(v.phase, 'idle', 'old sound changes nothing any more')
  await v.talk(); assert.equal(v.phase, 'listening'); await v.talk(); assert.deepEqual(last(v, 'ear')[2], { finish: true }); v.text = 'Never mind.'; v.log.length = 0
  await v.heard({ what: 'said', sound: Buffer.alloc(100), part: 3, why: 'button' }); assert.ok(!last(v, 'put')); assert.equal(v.phase, 'idle')
  await v.talk(); v.stop(); v.text = 'late words'; await v.heard({ what: 'said', sound: Buffer.alloc(100), part: 4, why: 'button' }); assert.ok(!last(v, 'put'), 'after Stop nothing is sent')
  { const w = make(); await w.sync(); w.from ??= () => {}; w.phase = 'speaking'; w.text = 'The weather is nice.'; await w.heard({ what: 'aside', sound: Buffer.alloc(9), from: 2 }); assert.equal(w.phase, 'speaking'); w.text = 'Hey Alfred, and tomorrow?'; await w.heard({ what: 'aside', sound: Buffer.alloc(9), from: 4 }); assert.equal(w.phase, 'listening'); assert.deepEqual(last(w, 'ear')[2], { open: 'name', from: 4, more: true }); w.close() }
  pass('Stop, "never mind" and talking over it work at once')
  // Said while the chat still works on something typed: the end of that is not the answer.
  v.lastWake = 0; v.put = async () => ({ sid: 's3', queued: true }); v.text = 'And what then?'; await v.talk(); await v.heard({ what: 'said', sound: Buffer.alloc(9), part: 9, why: 'button' }); v.log.length = 0
  v.event('complete', 's3'); await wait(20); assert.ok(!last(v, 'say')); v.event('start', 's3'); v.event('complete', 's3'); await until(() => last(v, 'say')); v.stop(); assert.equal(v.asked.size, 0)
  v.log.length = 0; for (const s of ['a', 'b', 'c']) { v.asked.set(s, [s]); v.event('complete', s) }
  await until(() => last(v, 'page')?.[1] === 'last'); assert.equal(v.log.filter((x) => x[1] === 'last').length, 1); v.from('playing', v.turn); v.log.length = 0; v.from('ended', v.turn); await until(() => last(v, 'page')?.[1] === 'last')
  v.stop(); v.log.length = 0; await wait(20); assert.ok(!last(v, 'say') && !v.next.length, 'Stop ends the ones that wait as well')
  pass('answers are told one after the other')
  pass('a request that waits in line gets its own answer')
  // Trouble never stays: the chat goes on, and the next try works.
  v.text = 'Hello there.'; v.put = async () => ({ problem: 'Open a chat first.' }); await v.talk(); await v.heard({ what: 'said', sound: Buffer.alloc(9), part: 5, why: 'button' }); assert.equal(last(v, 'note')[1], 'Open a chat first.'); assert.equal(v.phase, 'idle'); assert.equal(v.asked.size, 0)
  await v.talk(); v.from('problem', 'No microphone was found.'); assert.equal(v.phase, 'idle'); assert.equal(v.state().problem, 'No microphone was found.'); await v.talk(); assert.equal(v.phase, 'listening'); assert.equal(v.problem, '')
  v.put = async () => ({ sid: 's2' }); await v.heard({ what: 'said', sound: Buffer.alloc(9), part: 6, why: 'button' }); v.log.length = 0
  v.event('approval', 's2'); await until(() => last(v, 'say')); assert.match(last(v, 'say')[1], /screen/); v.from('ended', v.turn); v.log.length = 0; v.event('error', 's2'); await until(() => last(v, 'say')); assert.match(v.log.find((x) => x[0] === 'say')[1], /did not (?:work|go as planned)/i)
  pass('trouble is said in one sentence and the next try works')
  // Work that takes a while: one word that it goes on, and never over the answer or over somebody who talks.
  v = make(); await v.sync(); v.patience = 30; const ask1 = async () => { v.lastWake = 0; await v.talk(); await v.heard({ what: 'said', sound: Buffer.alloc(9), part: 1, why: 'button' }); v.log.length = 0 }
  await ask1(); await until(() => last(v, 'say')); assert.match(last(v, 'say')[1], /moment|on it|looking|little while/i); v.from('playing', v.turn); v.from('dry', v.turn); assert.equal(v.phase, 'thinking'); await wait(60); assert.equal(v.log.filter((x) => x[0] === 'say').length <= 2, true, 'said once')
  v.log.length = 0; v.event('complete', 's1'); await until(() => v.log.some((x) => x[0] === 'say' && /folder/.test(x[1]))); await until(() => last(v, 'page')?.[1] === 'last'); v.stop()
  v.patience = 200; await ask1(); v.event('complete', 's1'); await wait(300); assert.ok(!v.log.some((x) => x[0] === 'say' && /moment|on it\b|looking into|little while/i.test(x[1])), 'nothing is said over the answer'); v.stop()
  v.patience = 30; await ask1(); await v.talk(); await wait(60); assert.ok(!last(v, 'say'), 'nothing is said while somebody talks')
  // The answer is being written already: its first sentence does not have to wait behind a filler.
  await ask1(); v.event('start', 's1'); { const give = v.follow('s1'); give({ text: 'It is in the' }); await wait(120); assert.ok(!last(v, 'say'), JSON.stringify(last(v, 'say'))); give({ text: ' old folder. It' }); await until(() => last(v, 'say')); assert.match(last(v, 'say')[1], /^It is in the old folder/) } v.stop()
  // A look at a file, at this PC or at the web takes a few seconds, so a short word comes at once: when the app knows that a look comes first, or when the
  // model begins one. Without a look nothing is said that early, and the manner that knows no filler stays silent.
  const fillers = () => v.log.filter((x) => x[0] === 'say').map((x) => x[1]), brief = /^(?:One moment|Allow me a moment|Let me see), sir\.$/
  v.patience = 5000; for (const x of [{ look: true }, { tool: 'glob' }, { tool: 'web_search' }, {}]) { await ask1(); v.event('start', 's1'); const give = v.follow('s1'); give(x); give({ end: true }); if (x.look || x.tool) { await until(() => fillers().length); assert.match(fillers()[0], brief) } await wait(60); assert.equal(fillers().length, x.look || x.tool ? 1 : 0, JSON.stringify(x)); v.event('complete', 's1'); v.stop() }
  v.options.voiceStyle = 'facts'; await ask1(); v.event('start', 's1'); v.follow('s1')({ look: true }); await wait(60); assert.ok(!last(v, 'say')); v.event('complete', 's1'); v.stop(); v.options.voiceStyle = 'butler'
  // When it takes long, one more sentence says so. Not when the answer has begun, and not while the person has to allow something.
  v.patience = 20; const later = /^(?:This takes a little longer, sir\. I am still on it\.|I am still on it, sir\. It takes a little longer\.)$/
  { const begin = async () => { v.event('complete', 's1'); v.stop(); await ask1(); v.event('start', 's1'); const give = v.follow('s1'); give({ look: true }); await until(() => fillers().length); assert.match(fillers()[0], brief); return give }
    await begin(); await until(() => fillers().length > 1); await wait(250); assert.match(fillers().slice(1).join(' '), later, 'said once, and then it is quiet'); v.stop()
    { const give = await begin(); give({ tool: 'read' }); give({ end: true }); v.follow('s1')({ text: 'It is in the old folder. And' }); await until(() => fillers().length > 1); await wait(250); assert.deepEqual(fillers().slice(1), ['It is in the old folder.']) } v.stop()
    await ask1(); v.event('start', 's1'); await until(() => fillers().length > 1); await wait(250); assert.doesNotMatch(fillers()[0], later); assert.match(fillers().slice(1).join(' '), later, 'the same without a look'); v.stop(); v.event('stop', 's1')
    await begin(); v.event('approval', 's1'); await until(() => fillers().length > 1); await wait(250); assert.match(fillers().join(' '), /screen/); assert.doesNotMatch(fillers().join(' '), /longer/, 'they have to answer first'); v.stop()
    // Seen on a real PC: the window was answered, and two seconds later came the hint at it, behind the sentence before it. A hint that has not begun is dropped.
    { const hint = /on your screen/; v.patience = 5000; v.log.length = 0
      for (const [plays, answered, want] of [[600, true, 0], [400, false, 1], [0, true, 1]]) {
        const give = await begin(); v.log.length = 0; v.till = Date.now() + plays; v.event('approval', 's1'); await wait(plays ? 60 : 100); assert.equal(fillers().filter((x) => hint.test(x)).length, plays ? 0 : 1, 'it waits for its turn: ' + plays)
        if (answered) { v.answered('s1'); v.answered('s1') }
        await wait(plays + 60); assert.equal(fillers().filter((x) => hint.test(x)).length, want, `${plays} ${answered}`)
        give({ tool: 'edit' }); give({ end: true }); v.follow('s1')({ text: 'Milk is in your notes. And' }); await until(() => fillers().some((x) => /Milk/.test(x))); assert.equal(fillers().at(-1), 'Milk is in your notes.'); v.stop()
      }
      // Without the hint it is as if there had been no window: when it takes long, one sentence says so.
      v.patience = 20; await begin(); v.till = Date.now() + 600; v.event('approval', 's1'); await wait(20); v.answered('s1'); await until(() => fillers().length > 1); await wait(60); assert.match(fillers().slice(1).join(' '), later); v.stop(); v.patience = 5000
      // Answered in the moment in which the voice looks whether it knows the hint by heart.
      { const give = await begin(), { owns } = v; v.log.length = 0; v.owns = async (t) => { await wait(80); return owns.call(v, t) }; v.till = 0; v.event('approval', 's1'); await wait(30); v.answered('s1'); await wait(150); assert.equal(fillers().length, 0); assert.doesNotMatch(v.now.told, /undefined/); v.owns = owns; give({ tool: 'edit' }); give({ end: true }); v.follow('s1')({ text: 'Milk is in your notes. And' }); await until(() => fillers().length); assert.equal(fillers()[0], 'Milk is in your notes.'); v.stop(); delete v.owns }
      // The same for a window of another chat, which would have been told of behind this answer.
      await begin(); v.next.push(['approval', 's2', 'x'], ['complete', 's2', 'x'], ['approval', 's3', 'x']); v.answered('s2'); assert.deepEqual(v.next.map((x) => x.slice(0, 2)), [['complete', 's2'], ['approval', 's3']]); v.next.length = 0; v.stop() }
    // Behind the short word the ear is open again, so what comes to mind now still belongs to the request. The voice itself in the room does not.
    const halts = []; v.halt = (sid) => halts.push(sid); v.patience = 5000; await begin(); const asked = v.now.question; v.from('playing', v.turn); assert.ok(!v.carried); v.log.length = 0; v.from('dry', v.turn); assert.deepEqual(last(v, 'ear')[2], { open: 'on' }); assert.ok(v.carried)
    const add = async (t) => { v.text = t; v.breath = 0; await v.heard({ what: 'begin', why: 'on' }); await v.heard({ what: 'pause', sound: Buffer.alloc(9), part: 3, why: 'on' }) }
    await add(v.now.told.trim()); assert.equal(v.phase, 'thinking', 'its own words change nothing'); assert.equal(halts.length, 0); await add(`${v.now.told.trim()} And on the other drive.`); assert.equal(v.words, `${asked} And on the other drive.`); assert.deepEqual(halts, ['s1']); v.stop(); v.halt = () => {}; v.event('stop', 's1'); v.text = undefined }
  // Somebody may be in danger: whom to call is said at once, also in the manner that says no other filler, and only once.
  for (const style of ['butler', 'facts']) {
    v.event('complete', 's1'); v.stop(); v.options.voiceStyle = style; await ask1(); await wait(60); assert.ok(!last(v, 'say'), 'the look at the web before this one is over')
    v.event('start', 's1'); const give = v.follow('s1'); give({ alarm: true }); await until(() => last(v, 'page')?.[1] === 'play'); give({ tool: 'research_web' }); give({ end: true }); await wait(60)
    assert.match(v.log.filter((x) => x[0] === 'say').map((x) => x[1]).join(' '), /^If this is happening now(?:, sir)?, call emergency services first\. (?:I am looking up the exact steps|The steps follow)\.$/)
    // The steps are told as well. A question behind it, whose answer stands in the chat already, needs no such word any more.
    const on = v.follow('s1'); on({ text: 'Call for help.\n\n1. Turn them on their side.\n2. Time it.\n' }); on({ end: true }); await until(() => /Time it/.test(last(v, 'say')[1])); assert.ok(!v.log.some((x) => x[0] === 'say' && /screen/.test(x[1])))
    v.event('complete', 's1'); v.stop(); v.log.length = 0; await ask1(); v.event('start', 's1'); const next = v.follow('s1'); next({ alarm: false }); next({ text: 'Stay with them.\n\n1. Keep them warm.\n2. Wait.\n' }); next({ end: true }); await until(() => /Wait/.test(last(v, 'say')?.[1])); assert.doesNotMatch(v.log.filter((x) => x[0] === 'say').map((x) => x[1]).join(' '), /happening now/)
    // Nobody phones from a house that smells of gas.
    v.event('complete', 's1'); v.stop(); v.log.length = 0; await ask1(); v.event('start', 's1'); v.follow('s1')({ alarm: 'out' }); await until(() => /steps/.test(last(v, 'say')?.[1])); assert.match(v.log.filter((x) => x[0] === 'say').map((x) => x[1]).join(' '), /^If this is happening now(?:, sir)?, get everybody out first,? and call emergency services from outside\. (?:I am looking up the exact steps|The steps follow)\.$/)
  }
  v.options.voiceStyle = 'butler'; v.close()
  pass('work that takes a while is not silent')
  // ---- a talk that flows
  { const { overhear } = require('../app/overhear.cjs'), res = new (require('node:events'))(), sent = [], heard = []
    res.write = (x) => sent.push(String(x)); res.end = (x) => { if (x) sent.push(String(x)) }
    overhear(res, (x) => heard.push(x)); const line = (d) => 'data: ' + JSON.stringify({ choices: [{ delta: d }] }) + '\n\n', all = line({ reasoning_content: 'hm' }) + line({ content: 'It is ' }) + ': still working\n\n' + line({ content: 'four\u00b0.' }) + line({ tool_calls: [{ index: 0, function: { name: 'run_python', arguments: '' } }] }) + line({ tool_calls: [{ index: 0, function: { arguments: '{}' } }] }) + 'data: [DONE]\n\n', bytes = Buffer.from(all)
    for (let i = 0; i < bytes.length; i += 7) res.write(bytes.subarray(i, i + 7)); res.end(); res.emit('close')
    assert.equal(heard.map((x) => x.text || '').join(''), 'It is four\u00b0.'); assert.deepEqual(heard.filter((x) => !x.text), [{ tool: 'run_python' }, { end: true }]) }
  const { Flow, MOST, STEPS } = require(at('flow.cjs')), slice = (t, n = 3, o) => { const f = new Flow(o), out = []; for (let i = 0; i < t.length; i += n) out.push(...f.push(t.slice(i, i + n))); const early = out.length; out.push(...f.end()); return { out, early, f } }
  { const x = slice('The capital is **Canberra**. Mr. Holm has version 3.5 of it. And more'); assert.deepEqual(x.out, ['The capital is Canberra.', 'Mr. Holm has version 3.5 of it.', 'And more']); assert.equal(x.early, 2, 'a whole sentence does not wait for the next one')
    assert.deepEqual(slice('Acme Inc. is late. The U.S. office is closed on Dec. 31, sir. And more').out, ['Acme Inc. is late.', 'The U.S. office is closed on Dec. 31, sir.', 'And more'])
    const y = slice('# Title\nIt is cold.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nlet a = 1. b\n```\n- Bring a coat.\n'); assert.deepEqual(y.out, ['It is cold.'], 'what stands below the first paragraph is for the screen')
    const z = slice('One two three four five six seven eight nine ten. '.repeat(20) + 'Shall I go on?'); assert.ok(z.f.words <= MOST && z.f.words > MOST - 11)
    // Seen on a real PC: the voice told how to connect the cables, and not that the car has to be started then. A summary that long is told to its end, and of a longer one they hear that there is more.
    const car = 'To jumpstart a car, you need another running vehicle and jumper cables. Connect the red clamp to the dead battery\'s positive terminal, then to the good battery\'s positive. Connect the black clamp to the good battery\'s negative, and the other black clamp to an unpainted metal part on the dead car\'s engine block. Start the donor car, then try starting the dead one. Remove cables in reverse order.'
    const c = slice(`${car}\n\n1. Park the cars.`, 3, { rest: 'The rest is on your screen.' }); assert.equal(c.out.join(' '), car); const w = slice(`${car} ${car}\n\nMore.`, 3, { rest: 'The rest is on your screen.' }); assert.equal(w.out.at(-1), 'The rest is on your screen.'); assert.equal(w.out.filter((s) => /screen/.test(s)).length, 1); assert.ok(w.out.length > 6 && w.f.cut && !c.f.cut)
    // What was announced as being on the screen is not read a moment later. A warning or a question still comes.
    { const o = (end) => ({ question: 'How do I jump start a car?', answer: `${car} ${car} ${end}`, said: w.out.join(' '), cut: true, name: 'Alfred', style: 'butler', call: 'sir' })
      assert.equal(await S.missing({ ...o('Dust the hood.'), ask: async () => 'Dust the hood.' }), ''); assert.equal(await S.missing({ ...o('Never let the clamps touch.'), ask: async () => 'NOTHING' }), 'Never let the clamps touch.'); assert.equal(await S.missing({ ...o('Which car is it?'), ask: async () => 'NOTHING' }), 'Which car is it?')
      const tip = "If the car won't start after this, the battery may be too damaged."; assert.equal(await S.missing({ ...o(tip), ask: async () => tip }), '', 'a tip is no warning'); const gas = "If you can't see the cables, do not touch the battery."; assert.equal(await S.missing({ ...o(gas), ask: async () => gas }), gas)
      assert.equal(await S.missing({ ...o('Dust the hood.'), said: `${car} ${car}`, cut: false, ask: () => assert.fail('no model is needed for this') }), 'Dust the hood.') }
    const all = slice('# Title\nOnce there was a fox.\n\nIt was red.\n\n- It ran.\n', 3, { all: true }); assert.deepEqual(all.out, ['Title', 'Once there was a fox.', 'It was red.', 'It ran.']); assert.equal(all.early, 4)
    y.f.anew(); assert.deepEqual(y.f.end(), ['Title.', 'It is cold.', 'Bring a coat.'], 'once more, and all of it')
    // Seen on a real PC: the model answered, searched once more and wrote the same answer again, and the voice said the same sentence twice.
    const f = new Flow(), lease = 'Lease if you change cars every three to four years; buy if you keep it longer than that.'; assert.deepEqual(f.push(`${lease} It saves money.\n\nMore`), [lease, 'It saves money.']); f.unsaid(['It saves money.']); f.step()
    assert.deepEqual(f.push(`${lease} It saves money. New cars pay a tax.\n\nMore`), ['It saves money.', 'New cars pay a tax.'], 'what was only written and never heard is told'); assert.equal(f.told.join(' '), `${lease} It saves money. New cars pay a tax.`, 'all of it counts as told')
    f.step(); assert.deepEqual(f.push('Buy if you keep it longer than that. A tax. Lease if you change cars every five years; buy if you keep it longer than that.\n\nx'), ['A tax.', 'Lease if you change cars every five years; buy if you keep it longer than that.'], 'another number is another answer, and so is a word that only stood in a longer sentence')
    f.step(); f.anew(); assert.deepEqual(f.push(`${lease}\n\nx`), [lease], 'who wants to hear all of it hears it again') }
  // Seen in the whole app: of each step in a numbered list the first sentence was left out, because "1." had counted as a sentence for a moment.
  { const steps = ['1.  **Stay calm**: Do not run. Sit down.', '2. Call for help.', '10) Wait. It takes 3.5 minutes.'], want = ['How to help:', 'Stay calm: Do not run.', 'Sit down.', 'Call for help.', 'Wait.', 'It takes 3.5 minutes.']
    for (const between of ['\n', '\n\n']) for (const n of [1, 2, 3, 5, 9, 500]) assert.deepEqual(slice(`**How to help:**\n\n${steps.join(between)}`, n, { all: true }).out, want, `${n} letters at once`) }
  // Somebody may be in danger, and nobody has a hand free to read: every step is told, up to a little more than a minute. An offer is not.
  { const help = 'Call 911 now.\n\n1. Stay with them.\n2. Turn them on their side.\n3. Never put anything in their mouth.\n\n| a | b |\n\nSource: First Aid | CDC\n\nWould you like more details?', f = new Flow({ rest: 'The rest is on your screen.' }); f.hurry(); f.step()
    assert.deepEqual([...f.push(help), ...f.end()], ['Call 911 now.', 'Stay with them.', 'Turn them on their side.', 'Never put anything in their mouth.']); assert.ok(!f.cut)
    // On a real PC the name of the page was read out behind the last step, and one step was the first sentence once more.
    for (const page of ['Source: Can You Put Out a Grease Fire? - Verywell Health', 'PSE&G Gas Leak Safety Page', 'The page is How to Put Out a Grease Fire - Lincoln County.', '**Poisoning in Children | UMass Memorial Health**', '- Source: CDC', 'Sodium hypochlorite poisoning: MedlinePlus Medical Encyclopedia', 'U.S. Fire Administration', 'St. John Ambulance: Choking']) for (const n of [1, 4, 500]) { const g = new Flow(); g.hurry()
      const out = [], all = `Call 911 if the fire is large. Never use water.\n\n1. Turn off the heat.\n2. Cover the pan.\n3. Call 911 if the fire is large.\n\nIf it goes on, get out.\n\n${page}`; for (let i = 0; i < all.length; i += n) out.push(...g.push(all.slice(i, i + n))); out.push(...g.end())
      assert.deepEqual(out, ['Call 911 if the fire is large.', 'Never use water.', 'Turn off the heat.', 'Cover the pan.', 'If it goes on, get out.'], `${page}, ${n} letters at once`) }
    // A warning without an end mark is no name of a page, also with a colon in it.
    for (const last of ['Never: put anything in their mouth', 'Important: call 911 after five minutes', '**Do not** leave them alone', 'Then wait. Stay with them']) for (const n of [1, 4, 500]) { const g = new Flow(), all = `Get out.\n\n1. Leave the door open.\n\n${last}`, out = []; g.hurry(); for (let i = 0; i < all.length; i += n) out.push(...g.push(all.slice(i, i + n))); out.push(...g.end()); assert.equal(out.join(' '), `Get out. Leave the door open. ${last.replace(/\*/g, '')}`, `${n}`) }
    // What is told already stays told, so no later sentence is lost.
    for (const n of [1, 4, 500]) { const g = new Flow(), all = 'Get out.\n\n1. Leave the door open.\n\nIs It Gas? - A Guide\nDo not go back in.', out = []; g.hurry(); for (let i = 0; i < all.length; i += n) out.push(...g.push(all.slice(i, i + n))); out.push(...g.end()); assert.equal(out.at(-1), 'Do not go back in.', `${n}: ${out}`) }
    { const g = new Flow(); g.hurry(); assert.match(g.push('Act now.\n\n1. Give five back blows\n   between the shoulder blades\n2. Check again.\n').concat(g.end()).join(' '), /between the shoulder blades/, 'the second line of a step is no name of a page') }
    assert.equal(S.points('How do I help with a seizure?', help, f.told.join(' ')), false, 'and nothing is said to be on the screen'); assert.deepEqual(S.pieces('Source: First Aid | CDC.'), ['Source: First Aid, CDC.'])
    f.step(); const long = [...f.push('Call 911 now.\n\n' + Array.from({ length: 40 }, (_, i) => `${i + 1}. Press down hard and fast ${i + 1} times on the chest.\n`).join('')), ...f.end()]; assert.ok(f.cut && f.words <= STEPS && f.words > STEPS - 12); assert.equal(long.at(-1), 'The rest is on your screen.') }
  // The names of sources are for the eye, and so is "here is how". Both were read out on a real PC.
  for (const [t, want] of [['Basil is harmed by cold [Serious Eats][Wedge Community Co-ops].', 'Basil is harmed by cold.'], ['It ended in 1945 [1]. It began in 1939[2, 3].', 'It ended in 1945. It began in 1939.'], ['It is 5% (see [Reuters](https://www.reuters.com/a), [BBC](https://bbc.com)). Good.', 'It is 5%. Good.'], ['It is cold. [Serious Eats] [BBC](https://bbc.com/x) Take a coat.', 'It is cold. Take a coat.'], ['It rains [Met Office].', 'It rains.'],
    ['Press [Enter].', 'Press Enter.'], ['You find it on [Reddit].', 'You find it on Reddit.'], ['Dear [Name], thank you.', 'Dear Name, thank you.'], ['Go to [your name] and then iCloud.', 'Go to your name and then iCloud.'], ['It is `list[0]`.', 'It is list[0].'], ['Use [VLC](https://vlc.org), [mpv](https://mpv.io).', 'Use VLC, mpv.'], ['The list [1, 2, 3] is sorted.'],
    ['The quickest way is a pre-tied one, but if you wish to tie one yourself, here is how.', 'The quickest way is a pre-tied one.'], ['It is easy, and here is how to do it.', 'It is easy.'], ['You need a jack; here are the steps:\n1. Stop.', 'You need a jack.\nStop.'], ['First, here is how: turn the valve to the left.'], ['To tie it, here is how.'], ['I saved it, here is the file.']]) assert.equal(S.sayable(t), want ?? t, t)
  for (const [t, want] of [['# Weather\n\n**It rains.** Take a coat.\nIt is cold.\n\nMore.', '**It rains.** Take a coat.\nIt is cold.'], ['Pack three things. Here is the list:\n- a\n- b', 'Pack three things.'], ['Here is the list:\n\n1. a', ''], ['- a\n- b', ''], ['Look.\n| a |\n|---|', 'Look.'], ['Use this:\n```js\nx\n```\nIt works.', ''], ['It is 14:05.', 'It is 14:05.'], ['', '']]) assert.equal(S.lead(t), want, t)
  // Seen on a real PC: "Process for twenty minutes" was said for canning beans, and the step went on "or twenty-five minutes for quarts".
  { const step = 'Process in a pressure canner for twenty minutes at eleven pounds, or twenty-five minutes for quarts.', first = 'You must use a pressure canner.', o = { question: 'How do I can green beans?', answer: `${first}\n\n1. Wash the beans and trim them.\n2. Fill the jars and leave one inch of space.\n3. ${step}\n4. Let the canner cool down for 10 minutes before you open it.`, said: first, name: 'Alfred', style: 'butler', call: 'sir' }
    const more = (t) => S.missing({ ...o, ask: async () => t }).then((x) => x.replace(/^[^.]*screen\.\s*/, ''))
    assert.equal(await more('Process in a pressure canner for twenty minutes at eleven pounds.'), step, 'a step is told with all of its numbers'); assert.equal(await more('Let the canner cool down for 10 minutes first.'), 'Let the canner cool down for 10 minutes first.'); assert.equal(await more('NOTHING'), '') }
  // Heard on a real PC: "Wait at least 10 minutes before proceeding if you smell gas." The answer said to leave at once then. A condition is told as it stands there, or not at all.
  { const more = (answer, t, o) => S.missing({ question: 'How do I relight the pilot light on my water heater?', answer, said: S.lead(answer), name: 'Alfred', style: 'butler', call: 'sir', ask: async () => t, ...o }).then((x) => x.replace(/^[^.]*screen\.\s*/, '')), first = 'Turn the knob to pilot and hold it down while you press the igniter.', wait = 'Turn the control knob to OFF and wait at least 10 minutes for any gas to dissipate.', leave = 'If you smell gas, stop immediately, leave the house and call the gas company.'
    const steps = `${first}\n\n1. ${wait}\n2. ${leave}\n3. Turn the knob to PILOT.\n4. Hold it for 30 to 60 seconds after the flame is lit.`, prose = `${first}\n\nIf you smell gas, stop immediately and call a professional. Wait at least 10 minutes before you try again, so that the gas can go away.`
    for (const [answer, got, want] of [[steps, 'Wait at least 10 minutes before proceeding if you smell gas.', wait], [steps, 'If you smell gas, wait at least 10 minutes.', wait], [steps, 'If you smell gas, stop immediately and call the gas company.', leave], [steps, 'Hold it for 60 seconds once the flame is lit.', 'Hold it for 30 to 60 seconds after the flame is lit.'], [steps, 'Do not touch it until it is cold.', ''], [steps, 'Wait until the flame is blue.', ''], [prose, 'Wait at least 10 minutes before proceeding if you smell gas.', 'Wait at least 10 minutes before you try again, so that the gas can go away.']]) assert.equal(await more(answer, got), want, got)
    // What the row of a table says cannot be read out, and "by then" says nothing without the sentence before it.
    const o = { question: 'What does the letter say?' }, rent = 'Your rent rises to $1,260 a month.\n\nPlease sign the form and send it back by January 15. If we do not hear from you by then, the lease ends on March 31.', kept = 'If they do not hear from you by January 15, the lease ends on March 31.', late = 'If you pay after March 5, there is a late fee of 50 dollars.'
    assert.equal(await more(rent, kept, o), kept); assert.equal(await more(rent, 'If you move out before January 15, the lease ends on March 31.', o), 'If we do not hear from you by then, the lease ends on March 31.'); assert.equal(await more('It is due soon.\n\n| What | When |\n|---|---|\n| Late fee | 50 dollars after March 5 |\n\nMiller Garage sent it on November 19.', late, o), late)
    // Without a condition its own words are fine, and a warning stays one in the words of the answer.
    assert.equal(await more(steps, 'Wait at least 10 minutes with the knob on OFF.'), 'Wait at least 10 minutes with the knob on OFF.'); assert.equal(await more('Wipe it with a damp cloth.\n\n- Unplug it first.\n- Let it dry before you plug it in.', "Don't plug it in before it is dry.", { question: 'What helps against crumbs in a toaster?', looked: false }), 'Let it dry before you plug it in.') }
  pass('the first paragraph is told as soon as its sentences are written, and what stands below it is for reading')
  // ---- what was not said, but matters
  { const list = 'Two of the 340 files are a problem.\n\n| File | Finding |\n|---|---|\n| setup.exe | in quarantine |\n| notes.docm | holds a macro |\n\nThe scan took 41 seconds. Do not open notes.docm.', said = 'Two of the 340 files are a problem.'
    const more = (ask, o = {}) => S.missing({ question: 'What did the scan find?', answer: list, said, name: 'Alfred', style: 'butler', call: 'sir', ask, ...o }), never = () => assert.fail('no model is needed for this')
    let sees, most; assert.equal(await more(async (m, n) => { sees = m; most = n; return '"Do not open notes.docm, it holds a macro."' }), 'Do not open notes.docm, it holds a macro.'); assert.ok(sees.at(-1).content.includes(said) && sees.at(-1).content.includes('| notes.docm |') && most <= 120)
    for (const t of ['NOTHING', 'Nothing.', '"nothing"']) assert.equal(await more(async () => t), '', t)
    assert.equal(await more(async () => 'The scan took 77 seconds. Do not open notes.docm.'), 'Do not open notes.docm.', 'only what stands in the answer'); assert.equal(await more(async () => 'Two of the 340 files are a problem.'), '', 'never the same again'); assert.equal(await more(async () => 'word '.repeat(90) + '.'), '', 'never a lecture')
    assert.match(await more(async () => { throw Error('busy') }), /on your screen/); await assert.rejects(more(async () => { throw new DOMException('x', 'AbortError') }))
    // A question for the person is never lost, and it comes last.
    const ask = list + ' Shall I delete it?'; for (const t of ['NOTHING', 'word '.repeat(90)]) assert.equal(await more(async () => t, { answer: ask }), 'Shall I delete it?'); assert.equal(await more(async () => 'Do not open notes.docm.', { answer: ask }), 'Do not open notes.docm. Shall I delete it?'); assert.match(await more(async () => { throw Error('busy') }, { answer: ask }), /screen\. Shall I delete it\?$/)
    // Seen on a real PC: of three choices only the last one was told, because its line ends with the question mark.
    { const full = 'I cannot rename it, because costs.csv is there already.\n\nWould you like me to:\n1. Rename budget.csv to a different name (e.g., budget_old.csv)?\n2. Delete costs.csv first?\n3. Keep both files with their current names?', told = S.lead(full), all = 'Would you like me to rename budget.csv to a different name, or delete costs.csv first, or keep both files with their current names?'
      assert.equal(await more(never, { answer: full, said: told, looked: false }), all); assert.equal(await more(async () => 'NOTHING', { answer: full, said: told }), all); assert.equal(await more(async () => 'Do not open notes.docm. Shall I keep both?', { answer: list + full.slice(full.indexOf('\n\nWould')) }), 'Do not open notes.docm. ' + all)
      const ends = (answer, said = '') => S.choices(answer)?.ask(said, 'FAR'), which = 'Which format would you like?'
      for (const [answer, want, said] of [[`${which}\n\n- Word\n- PDF\n- Text`, 'Which format would you like: Word, PDF or Text?'], [`${which}\n\n- **Word**: with headings, and a table\n- **PDF**: for printing`, 'Word or PDF?', which], [`${which}\n\nOptions:\n- Word (.docx)\n- PDF (.pdf)`, 'Which format would you like: Word or PDF?'], [`I read it. ${which}\n\n**Your options:**\n\n- Word\n- PDF`, 'Word or PDF?', `I read it. ${which}`], ['Shall I delete them?\n\nFiles:\n- a.txt\n- b.txt'], ['I can do this.\n\nOptions:\n- Word\n- PDF'], ['I found two.\n\n- a 1.csv\n- a 2.csv\n\nWhich one shall I open?', 'Which one shall I open: a 1.csv or a 2.csv?'], ['I can:\n- Rename it\n- Delete it\n\nWhat shall I do?', 'What shall I do: Rename it or Delete it?'], ['Two things first:\n1. What is the title?\n2. Who reads it?', 'What is the title? Who reads it?'],
        [which + '\n' + 'abcdef'.split('').map((x) => '- ' + x).join('\n'), 'FAR'], ['Would you like me to:\n- Explain more?\n- Give an example?', ''], ['The scan found:\n- 3 viruses\n- 2 warnings\n\nShall I delete them?'], ['The scan found:\n- 3 viruses\n- 2 warnings\n\nWhat would you like to do?'], ['Done.\n\n- a.txt\n- b.txt'], ['It is done. Shall I delete it?'], ['']]) assert.equal(ends(answer, said), want, answer)
      assert.match(await more(never, { answer: which + '\n' + 'abcdef'.split('').map((x) => '- ' + x).join('\n'), said: which, looked: false }), /^The choices are on your screen, sir\. Which one would you like\?$/); assert.equal(await more(never, { answer: 'Would you like me to:\n- Explain more?\n- Give an example?', said: 'x', looked: false }), '') }
    // Seen on a real PC: "Please specify which file and the new name you wish to use." and right behind it the question itself.
    { const files = 'I see two files in the workspace: budget.csv and notes.txt.', q = 'Which file would you like to rename, and what should the new name be?', o = { question: 'Rename the file.', answer: `${files}\n\n${q}`, said: files }
      for (const t of ['Please specify which file and the new name you wish to use.', 'Tell me the file and its new name.', 'The file to rename and what the new name should be.']) assert.equal(await more(async () => t, o), q, t)
      assert.equal(await more(async () => 'Please specify which file.', { ...o, said: `${files} ${q}`, answer: `${files} The first one holds what was spent on rent and on food in each month since October.\n\n${q}` }), '', 'also when it was told before') }
    // An offer that nobody has to answer stays on the screen, also where it stands in the first paragraph.
    for (const t of ['Would you like a regional breakdown?', 'Shall I investigate these issues?', 'Would you like me to move them somewhere else or perform any additional organization?']) assert.equal(await more(async () => 'NOTHING', { answer: `${list} ${t}` }), '', t)
    // A line of a table is for the eyes. Heard on a real PC, behind the one number that was asked for.
    { const row = 'The costs.csv row for August reads: month,rent,food,phone,gym,power,water with values 1250,459,45,30,61,30,30.'
      for (const t of [row, 'The row is 120,459,452,305,610.', 'Aug|1250|459|45|30|61']) assert.ok(S.idle(t), t); for (const t of ['You spent 1,250,300 dollars on rent, food, gas, water and power.', 'That is 1,234,567,890 people.', 'The debt is 36,000,000,000,000 dollars.', 'Rent, food, phone, gym and power add up to 1,815.', 'The buses leave at 10:30, 11:30, 12:30, 13:30 and 14:30.']) assert.ok(!S.idle(t), t)
      assert.deepEqual(slice(`You spent 30 on power in August. ${row} It is the lowest of the year.`).out, ['You spent 30 on power in August.', 'It is the lowest of the year.']); assert.deepEqual(slice(row).out, [row], 'an answer that is nothing else is still told') }
    for (const t of ['Below are the steps.', 'Here are the steps you need.', 'The exact steps are listed below.', 'Here is a detailed breakdown.', 'See below.', 'Below is the procedure, sir.', 'Sir, here is how to do it.', 'Please follow the steps below.', 'Follow these steps.', 'The steps are as follows.']) assert.ok(S.idle(t), t); for (const t of ['It is five degrees below zero.', 'Here is the thing: it is late.', 'Here is how: turn the valve to the left.', 'The steps are easy.', 'Here is your file, budget.xlsx.', 'The list holds four names.', 'Follow the river to the bridge.', 'Below it lies the old town.', 'The process takes two days.', 'Follow the instructions of the fire brigade, and stay inside.']) assert.ok(!S.idle(t), t)
    { const { Flow } = require('../app/voice/flow.cjs'), f = new Flow(); assert.deepEqual(f.push('Two files are a problem. Would you like more details? Shall I delete them?\n\nx'), ['Two files are a problem.', 'Shall I delete them?']); assert.deepEqual(new Flow().push('Shall I look into it?\n\nx'), ['Shall I look into it?']) }
    // What the model knows by itself needs no more than a warning. Without one it is not even asked.
    { const sky = 'Air scatters blue light most.\n\n- Red light goes straight on, so the evening sky is red.\n- The sky of Mars is yellow brown because of its dust.', stain = 'Dab it with cold water at once.\n\n- Salt draws out the rest.\n- Never use hot water, it sets the stain.', o = (answer) => ({ answer, said: S.lead(answer), looked: false })
      assert.equal(await more(never, o(sky)), ''); assert.equal(await more(async () => 'The evening sky is red.', { ...o(sky), looked: true }), 'The evening sky is red.')
      assert.equal(await more(async () => 'Never use hot water, it sets the stain.', o(stain)), 'Never use hot water, it sets the stain.'); for (const t of ['Salt draws out the rest.', 'NOTHING']) assert.equal(await more(async () => t, o(stain)), 'Never use hot water, it sets the stain.', 'a small model passes over a plain warning')
      { const gas = 'Never connect the last cable to the dead battery itself, attach it to a grounded metal surface away from the battery to prevent sparks near hydrogen gas.'; assert.equal(await more(async () => 'NOTHING', o(stain.replace(/Never .*/, gas))), gas, 'also a long one') }
      assert.equal(await more(async () => 'NOTHING', { ...o(stain), said: `${S.lead(stain)} Never use hot water, it sets the stain.` }), ''); assert.equal(await more(async () => 'Salt draws out the rest.', o(stain.replace(/Never .*/, 'It never fails.'))), '')
      assert.equal(await more(never, { answer: 'It is forty-three point two.\n\n18% of 240 = 43.2', said: 'It is forty-three point two.', looked: false }), '') }
    // Somebody asks which files there are, and only hears of the largest. The list is not read out, but it is mentioned, unless its lines were told.
    { const files = 'The largest file is budget.xlsx with 2.4 MB, sir.\n\n1. budget.xlsx, 2.4 MB\n2. notes.txt, 3 KB\n3. photo.jpg, 1.1 MB', said = S.lead(files), o = { question: 'What files are in my folder and which one is the largest?', answer: files, said }, nothing = async () => 'NOTHING'
      assert.match(await more(nothing, o), /^(?:The list is|You will find the list) on your screen\.$/); assert.equal(await more(nothing, { ...o, style: 'facts' }), 'The list is on your screen.'); assert.match(await more(nothing, { ...o, answer: list, said: 'Two of the 340 files are a problem.', question: 'Which files are a problem?' }), /table .*on your screen\.$/)
      assert.match(await more(nothing, { ...o, answer: `${files}\n\nShall I delete it?` }), /list .*on your screen\. Shall I delete it\?$/); assert.equal(await more(async () => 'The file notes.txt has 3 KB.', o), 'The file notes.txt has 3 KB.', 'one or the other')
      for (const x of [{ question: 'How big is the largest file?' }, { question: 'Which file is the largest?' }, { looked: false }, { said: `${said} The list is on your screen.` }, { said: 'There are budget.xlsx, notes.txt with 3 KB and photo.jpg with 1.1 MB. The first is the largest, 2.4 MB.' }]) assert.equal(await more(nothing, { ...o, ...x }), '', JSON.stringify(x)) }
    // Seen on a real PC: "how do I tie a bow tie?" was answered with the names of two knots, and without a word about the steps below.
    { const bow = 'There are two common ways, sir. Here is the first one:\n\n1. Put the tie around your neck.\n2. Cross the long end over the short one.\n3. Fold a loop and pull it tight.', o = { question: 'How do I tie a bow tie?', answer: bow, said: S.lead(bow), looked: false }, steps = '(?:The exact steps are|You will find the exact steps) on your screen\\.'
      assert.equal(o.said, 'There are two common ways, sir.'); assert.match(await more(never, o), new RegExp(`^${steps}$`)); assert.match(await more(async () => 'NOTHING', { ...o, answer: `${bow}\n\nNever pull at your neck.` }), new RegExp(`^${steps} Never pull at your neck\\.$`))
      assert.match(await more(async () => { throw Error('busy') }, { ...o, answer: `${bow}\n\nNever pull at your neck.` }), new RegExp(`^${steps}$`)); assert.match(await more(never, { ...o, answer: `${bow}\n\nIs it for a wedding?` }), new RegExp(`^${steps} Is it for a wedding\\?$`))
      // The model also writes them below headings or as plain sentences. A short rest is no reason to look at the screen.
      const rest = 'First, park both vehicles close together and stop both engines. Then put the red clamp on the plus pole of the dead battery and the other red one on the plus pole of the good battery. The black clamp goes on the minus pole of the good battery, and the last one on bare metal.', cars = { question: 'how do I jumpstart a car?', looked: false, said: 'Connect the cables, then start both cars.' }
      for (const body of [rest, `**Step 1: Park**\n${rest}`, `- ${rest.replace(/\. /g, '.\n- ')}`]) assert.match(await more(never, { ...cars, answer: `${cars.said}\n\n${body}` }), new RegExp(`^${steps}$`), body)
      assert.equal(await more(never, { ...cars, answer: `${cars.said}\n\n- First, park both vehicles close together.\n- Then stop both engines and put on the clamps.` }), ''); assert.equal(await more(never, { ...cars, question: 'Why does a car not start?', answer: `${cars.said}\n\n- ${rest}` }), '')
      for (const x of [{ question: 'Who made the first bow tie?' }, { said: 'Put it around your neck, cross the long end over the short one, then fold a loop and pull it tight.' }, { said: `${o.said} The rest is on your screen.` }]) assert.equal(await more(never, { ...o, ...x }), '', JSON.stringify(x)) }
    // Seen on a real PC: "is not a mortgage lender; please do not confuse the two", without its beginning, and nothing in the answer speaks of it.
    { const loan = 'A mortgage is a loan for a home.\n\n- The lender pays the seller.\n- You pay it back every month.\n- If you do not pay, the lender can take the home.', o = { question: 'How does a mortgage work?', answer: loan, said: S.lead(loan), looked: false }, odd = 'is not a mortgage lender; please do not confuse the two.'
      for (const t of [`FinalCommand, Inc. ${odd}`, `The F.H.A. ${odd}`, `Alfred ${odd}`, odd]) assert.equal(await more(async () => t, o), '', t)
      assert.equal(await more(async () => odd, { ...o, looked: true }), ''); assert.equal(await more(async () => 'If you do not pay it back, the lender can take your home.', o), 'If you do not pay, the lender can take the home.', 'in the words of the answer')
      // Seen there too: good news that has the word penalty in it.
      { const early = (s) => ({ ...o, answer: `${loan}\n- ${s}` }), free = 'You can prepay without penalty, which reduces the term or interest.', fee = 'There is a penalty of 2% when you pay it back early.'; assert.equal(await more(async () => free, early(free)), ''); assert.equal(await more(async () => fee, early(fee)), fee) }
      // Seen there too: an example with a wrong sum, and a step of the list. "First" and "before" alone make no warning.
      const sum = { ...o, answer: `${loan}\n- A loan of $300,000 at 6% costs $1,800 a month. In the first year about $21,600 of it is interest.` }, wash = { answer: 'Red wine stains need quick action.\n\n1. Blot the stain.\n2. Rinse with cold water.\n3. Apply dish soap before laundering.\n4. Do not use a dryer while you can still see it.', said: 'Red wine stains need quick action.', looked: false }
      assert.equal(await more(async () => 'For a loan of $300,000 at 6 percent, your first year pays about $21,600 in interest.', sum), ''); assert.equal(await more(async () => 'Blot the stain, rinse with cold water and apply dish soap before laundering.', wash), '')
      assert.equal(await more(async () => 'Do not use a dryer while you can still see it.', wash), 'Do not use a dryer while you can still see it.')
      assert.equal(await more(async () => 'Turn off the water first.', { answer: 'Take out the trap.\n\n1. Turn off the water first.\n2. Put a bucket below it.', said: 'Take out the trap.', looked: false }), 'Turn off the water first.') }
    // Whoever is to be called is named so in the answer. "Them" is the bank here and not the shop.
    { const bank = 'There is an alert from your bank.\n\n1. **Bank**: the card was charged $612.00 at Nordic Air. If this was not you, call them at once.\n2. **School**: write to Mrs. Lind about the camp.', o = { answer: bank, said: 'There is an alert from your bank.' }
      assert.equal(await more(async () => 'Call Nordic Air if you did not make the charge of $612.', o), ''); assert.equal(await more(async () => 'If the $612 at Nordic Air was not you, call them at once.', o), 'If the $612 at Nordic Air was not you, call them at once.'); assert.equal(await more(async () => 'Write to Mrs. Lind about the camp.', o), 'Write to Mrs. Lind about the camp.') }
    // Short prose is read as it is, and an answer that was said already needs nothing.
    assert.equal(await more(never, { answer: 'It is Canberra.\n\nMany people think of Sydney.', said: 'It is Canberra, sir.' }), 'Many people think of Sydney.'); assert.equal(await more(never, { answer: 'It is **Canberra**.', said: 'It is Canberra.' }), '') }
  // What the app itself found wrong with an answer stands below it on the screen, and is told in its own words. Seen on a real PC: only a part of a long text was read, and that stood
  // on the screen alone.
  { const a = 'All twelve photos are PNG files now.', but = (r, said = a) => { const x = S.remarks(`${a}\n\n${r}`, said, 'Look at it.'); assert.equal(x.rest, a, r); return x.but }
    for (const [r, want] of [
      ['> **Not confirmed:** the last command stopped with an error (PermissionError: int(x) [Errno 13] Permission denied: photo7.jpg), so part of this may not be done.', 'But the last command stopped with an error, so part of this may not be done.'],
      ['> **Not confirmed:** the last command stopped with an error (Error:\nPermissionError: no), so part of this may not be done.\n\n> **Checked by the app, still open:** photo7.png does not exist.', 'But the last command stopped with an error, so part of this may not be done. photo7.png does not exist.'],
      ['> **Not confirmed:** lines 55 to 547 of harbour.txt did not fit into this chat and were not read, so something may be missing here.', 'But lines 55 to 547 of harbour.txt did not fit into this chat and were not read, so something may be missing here.'],
      ['> **Checked by the app:** This answer says 12, but photos.csv says 11.', 'But this answer says 12, but photos.csv says 11.'], ['> **Checked by the app, still open:** photo7.png does not exist.', 'But photo7.png does not exist.'],
      ['> **Left unchanged:** no file was changed. The repair only stands in this answer.\n\n> **Not confirmed:** photo7.jpg could not be read, so nothing in this answer about it is proven.', 'But no file was changed. The repair only stands in this answer. photo7.jpg could not be read, so nothing in this answer about it is proven.'],
      [`> **Left unchanged:** ${'"old name" is still in page.html. '.repeat(1)}${Array.from({ length: 9 }, (_, i) => `Heading ${i} of the old page still has the old name.`).join(' ')}`, 'Look at it.'],
    ]) assert.equal(but(r), want, r)
    assert.equal(but('> **Not confirmed:** photo7.jpg could not be read, so nothing in this answer about it is proven.', 'I could not read photo7.jpg, so nothing about it is proven in this answer.'), '', 'they heard it already')
    // A quote of somebody else, a heading and an answer without a remark stay as they are.
    for (const t of [a, `${a}\n\n> Be yourself. Everyone else is already taken.`, `${a}\n\n**Not confirmed:** two of them.`, `${a}\n\n> **Photos** are pictures.`, `${a}\n\n> **Note:** Keep the old ones as well.`]) assert.deepEqual(S.remarks(t, a, 'Look at it.'), { rest: t, but: '' }, t)
    // Every label that a part of the app puts below an answer is known here.
    const own = path.join(__dirname, '..', 'app'), labels = new Set(fs.readdirSync(own).filter((f) => f.endsWith('.cjs')).flatMap((f) => [...fs.readFileSync(path.join(own, f), 'utf8').matchAll(/> \*\*([A-Z][^*\n:]+):\*\*/g)].map((m) => m[1])))
    assert.ok(labels.size >= 8, [...labels].join()); for (const l of labels) assert.equal(but(`> **${l}:** It is open.`), 'But it is open.', l) }
  pass('after the summary only what matters and was not said yet is added, and never anything that is not in the answer')
  for (const t of ['Tell me a story.', 'Tell me another joke', 'Do you know any good jokes?', 'Write a short poem about the sea.', 'Can you read me the mail from Ben?', 'Read the letter to me', 'Sing a song', 'Read it out loud.']) assert.ok(S.wantsAll(t), t)
  for (const t of ['What is the capital of Australia?', 'Read the log and find out why it failed', 'Tell me what the story is about in short', 'Read me the important parts of the mail', 'Summarize the poem', 'What did the test say?', 'Read the file budget.csv']) assert.ok(!S.wantsAll(t), t)
  for (const [t, want] of [['Read me all of it.', 'all'], ['Read it to me', 'all'], ['Can you read the whole answer?', 'all'], ['Okay, read everything out loud please', 'all'], ['Read me the rest.', 'rest'], ['Go ahead and tell me the rest of it', 'rest'], ['Read the file to me', ''], ['Tell me more about Sydney', ''], ['Read me the mail from Ben', ''], ['Tell me everything about whales', ''], ['Delete all of it', '']]) assert.equal(S.reads(t), want, t)
  assert.equal(S.recital('# A\nOne is here.\n\n1. Two\n2. Three\n\n| a |\n|---|\n| 1 |', 'One is here.', 'The rest is on your screen.'), 'A. Two. Three. The rest is on your screen.')
  assert.match(M.aloud('butler', 'sir'), /first paragraph is a short summary/); assert.match(M.aloud('butler', 'sir', true), /whole reply is read/); assert.doesNotMatch(M.aloud('facts', 'sir'), /"sir"/)
  pass('a story is told in full, and "read me all of it" is known')
  // "Was the hotel in Rome cheaper?" came out as "No", with the right prices behind it. Only such a question brings the rule along.
  for (const t of ['Is my new rent more than 1,250 dollars?', 'Was the hotel in Rome cheaper than the one in Oslo?', 'hey, did I spend more on food in November than in October', "Isn't Sydney the capital of Australia?", 'Can you tell me whether the backup worked?', 'Check if my drive is full.', 'Can cats see in the dark?', 'My rent is 1,260 now. Is that more than before?', 'The hotel in Rome was cheaper, right?', 'Have you saved the file?', 'Okay, so is the Nile longer than the Rhine?', 'Does it say whether I have to be at home or not?']) assert.ok(S.whether(t), t)
  for (const t of ['What is the capital of Australia?', 'Can you open the browser?', 'Will you read me the letter?', 'Rename budget.csv to costs.csv.', 'Is it a virus or a bacterium?', 'Should I lease or buy a car?', 'If I save 150 dollars a month, how much is that in three years?', 'Do you know a good joke?', 'How do I tell if a wild mushroom is safe to eat?', 'Tell me what to do if I smell gas.', 'When does my rent go up?']) assert.ok(!S.whether(t), t)
  // What somebody may do needs a plain "No, never" as its first word.
  for (const t of ['Can I mix bleach with vinegar?', 'Is it safe to eat raw eggs?', 'Can my dog eat chocolate?', 'Is tap water safe to drink?', 'Should I pour water on it?']) assert.ok(!S.whether(t), t)
  for (const t of ['Do I have to be at home on January 8?', 'Are the brakes of the car okay?', 'Is it too late to send the form back on January 12?']) assert.ok(S.whether(t), t)
  for (const x of ['butler', 'friendly', 'facts']) { assert.match(M.aloud(x, 'sir', false, true), /asks whether something is so\. Never begin with yes or no: name the thing itself and say how it is\. Never mention this note\.</); assert.doesNotMatch(M.aloud(x, 'sir') + M.aloud(x, 'sir', true, true), /yes or no/) }
  pass('a question that wants a yes or a no is answered with the fact itself')
  // What claims that something is done waits for the step that does it (heed in index.cjs), and it is told once.
  for (const t of ['Milk has been added to your notes.', "I've added milk to your notes.", 'Done, sir.', 'Your notes now include milk.', 'budget.csv is now called costs.csv.', 'Very well, sir, I have added it.', 'The gym cost now reads 35.', 'I made a copy of budget.csv.', "It's done, sir."]) assert.ok(S.claims(t), t)
  for (const t of ['I shall remove that line for you, sir.', 'Let me add that to your notes.', 'Milk has not been added.', 'Shall I add milk to your notes?', 'It can be added later.', 'Once it has been added, you can close the file.', 'Nothing has been changed.', 'Your rent rises to $1,260 a month.', 'You have done well.', 'This is how it is done.']) assert.ok(!S.claims(t), t)
  // The same with fewer words counts only where it is about the request: a recipe and a story have such sentences as well.
  { const add = 'Add milk to my notes.', set = 'Set the gym in December to 35 in my budget.', bread = 'Write me a recipe for bread.'
    for (const [t, ask] of [['Added milk to your notes.', add], ['Milk added to your notes.', add], ['Very well, sir, added it to your notes.', add], ['Added.', add], ['The change is complete.', add], ['Updated the gym in December to 35.', set], ['Set the gym in December to 35.', set], ['Added milk to your notes.', 'Yes, please.'], ['Set the gym in December to 35.', 'Yes, set the gym in December.'], ['Added milk to your notes.', '']]) assert.ok(S.claims(t, ask), `${t} (${ask})`)
    for (const [t, ask] of [['Set the oven to 220 degrees.', bread], ['Put the dough into a bowl.', bread], ['Set the oven to 220 degrees.', 'Yes, please.'], ['The old house built in 1900 stood empty.', 'Write me a story about a dog.'], ['Written by Jane Austen in 1813.', 'Open the novel by Jane Austen.'], ['Milk not added to your notes.', add], ['Added milk to your notes?', add], ['You added milk to it.', add], ['The gym is what you set to 35.', set]]) assert.ok(!S.claims(t, ask), `${t} (${ask})`) }
  for (const t of ['Add milk to my notes.', 'Yes, please.', 'Can you rename my notes to diary?', 'We are out of milk. Put it on my list.', 'Go ahead.', 'And bread too.', 'Bread as well, please.', 'Hey Alfred, and eggs, butter and rice.', 'The dentist too.', 'And call Priya.', 'Get rid of the heater.', 'Move the dentist to Friday.', 'Reschedule the dentist to Friday.', 'Postpone it to Friday.', 'Reduce the rent to 1250.', 'I meant oat milk.', 'The same for November.']) assert.ok(S.orders(t), t); for (const t of ['What did you change?', 'How do I rename a file?', 'Has the meeting been moved?', 'Tell me a story.', 'Look up the weather in Boston.', 'You too.', 'Good night to you too.', 'The same to you too.', 'I like it too.', 'And in German.', 'And the lowest?', 'And is it open.', 'And tell me the time.', 'And one more thing.']) assert.ok(!S.orders(t), t)
  { const milk = ['Milk has been added to your notes.'], gym = ['The December gym value has been set to 35.'], add = 'Add milk to my notes.', set = 'Set the gym in December to 35 in my budget.'
    for (const [t, told, ask] of [['Done, sir.', milk, add], ['The file has been successfully updated, sir.', milk, add], ['The file notes.txt has been updated with the change.', milk, add], ['Your notes now include milk.', milk, add], ['The file budget.csv has been updated with the change.', gym, set], ['Milk has been added to your notes file.', ['Added milk to your notes.'], add], ['Milk is now at the end of the list.', milk, add], ['Added milk to your notes.', milk, add], ['The gym in December has been set to 35 in your budget.', ['Updated the gym in December to 35.'], set], ['Set the gym in December to 35.', gym, set], ['Done, sir.', ['Set the gym in December to 35.'], set], ['The heater note has been removed from your notes file.', ['The second line has been removed from your notes.'], 'Take the heater off my notes.'],
      // In a talk nobody names the place again, and there is only one.
      ['The gym expense for December has been updated from 30 to 35 in your budget.', ['The gym expense for December has been updated from 30 to 35.'], 'Set it to 35.'], ['The file budget.csv has been modified with the new value.', ['The gym expense for December has been updated from 30 to 35.'], 'Set it to 35.'], ['Done, sir.', ['Bread has been added to your notes.'], 'And bread too.'], ['Bread has been added to notes.txt.', ['Bread has been added.'], 'Bread too, please.']]) assert.ok(S.stale(t, told, ask), t)
    for (const [t, told, ask] of [['Tea has been added too.', milk, add], ['The file has been deleted.', milk, add], ['The value has been changed from 30 to 35.', milk, add], ['The file budget.csv has been updated.', milk, add], ['The file was not changed.', milk, add], ['The heater line has been removed from your notes.', ['Done, sir.'], add], ['Done.', ['I shall add it, sir.'], add], ['Milk and tea have been added to your notes.', milk, 'Add milk and tea to my notes.'], ['The dentist has been removed from your notes.', ['The heater note has been removed from your notes.'], 'Remove the heater, the dentist from my notes.'], ['The gym in December has been set to 35 in your plan.', ['The gym in December has been set to 35 in your budget.'], 'Set the gym in December to 35 in my budget and in my plan.'], ['Milk has been added to your diary.', ['notes.txt has been renamed to diary.txt.'], 'Rename my notes to diary and add milk to it.'], ['The heater note has been removed, and two lines are left.', ['The second line has been removed from your notes.'], 'Take the heater off my notes.'], ['The rent has been set to 35 in your budget.', ['The gym has been set to 35.'], 'Set it to 35.'], ['Tea has been added as well.', ['Bread has been added.'], 'And bread too.'], ['Milk has been added to your budget.', ['Milk has been added to your notes.'], 'Add milk to my notes and to my budget.'], ['Milk has been added to your budget.', ['Milk has been added to your notes.'], 'Add milk to both.']]) assert.ok(!S.stale(t, told, ask), t)
    const o = { question: set, said: gym[0], name: 'Alfred', style: 'butler', call: 'sir', ask: () => assert.fail('no model is needed for this') }
    assert.equal(await S.missing({ ...o, answer: gym[0] + '\n\nThe file budget.csv has been updated with the change.' }), ''); assert.equal(await S.missing({ ...o, answer: gym[0] + '\n\nThe total for December has been updated to 1,755.' }), 'The total for December has been updated to 1,755.') }
  pass('that something is done is known as such, and told once')
  for (const t of ['Um', 'like', 'Like, um', 'So', 'Okay so, um', 'Let me think.', 'Hold on', 'I want to', 'Can you, uh', 'Hey']) assert.ok(S.hesitates(t) && S.patience(t, 0.99) >= 5, t)
  for (const t of ['Open YouTube', 'Yes', 'No', 'Stop', 'What time is it?', 'I think so', 'like the last one']) assert.ok(!S.hesitates(t), t)
  for (const t of ['Open the, um', 'Look it up, you know', 'Tell me about the']) assert.ok(S.patience(t, 0.1) >= 4, t)
  for (const t of ["What's the weather like?", 'How are you?', 'Open YouTube.', 'Turn it on.', 'Who was he?']) assert.ok(S.patience(t, 0.95) <= 0.7, t)
  for (const t of ['Thanks', "Okay, that's all.", 'Thank you so much!', 'Goodbye']) assert.ok(S.bye(t), t); for (const t of ['Thank you for the file, now open it', 'Is that all?', 'Okay']) assert.ok(!S.bye(t), t)
  assert.ok(S.nod('Uh-huh.') && S.nod('Okay, right') && !S.nod('Okay, open it')); assert.ok(S.echo('the folder is on your desk', 'Done, sir. The folder is on your desktop.') && !S.echo('no, put it into my documents', 'Done, sir. The folder is on your desktop.'))
  for (const [a1, b1, want] of [['Can you look up the weather in.', 'Chicago for tomorrow.', 'Can you look up the weather in Chicago for tomorrow.'], ['Open YouTube.', 'And play some music.', 'Open YouTube. And play some music.'], ['I want to, um,', 'open Chrome', 'I want to open Chrome']]) assert.equal(S.glue(a1, b1), want)
  // The thing itself is missing. An answer now would talk into the thinking.
  for (const t of ['Can you remind me?', 'Could you look up', 'I want you to make hum.', 'I want to buy', 'Please open', 'Remind me.', 'Look up']) assert.ok(S.patience(t, 0.99) >= 1.6 && S.patience(t, 0.05) >= 4, t)
  for (const t of ['Can you help me?', 'Can you open it?', 'Can you turn it on?', 'Can you open YouTube?', 'What do you want to know?', 'I want to go home.', 'Tell me what the capital of Australia is.', 'Look up where my keys are.', 'Who that man was.']) assert.ok(S.patience(t, 0.99) <= 0.7, t)
  for (const t of ['Tell me what is', 'What I want is', 'The capital of Australia is', 'Where are']) assert.ok(S.patience(t, 0.99) > 1, t)
  assert.equal(S.glue('Can you remind me?', 'To call the bank.'), 'Can you remind me to call the bank.'); assert.equal(S.glue('I want you to make hum.', 'A list of things.'), 'I want you to make a list of things.'); assert.equal(S.glue('Open YouTube.', 'And play music.'), 'Open YouTube. And play music.')
  // The writing puts a dot behind everything. A name that is still missing, and the first of several things, need time.
  for (const t of ['Go to the website called.', 'Look for a player named', 'My password is.', 'Go onto']) assert.ok(S.unfinished(t) && S.patience(t, 0.95) >= 2.4 && S.patience(t, 0.2) >= 4, t)
  for (const t of ['Search for a gamer tag called unit.', 'First, open my downloads folder.', 'I want you to do a few things.', 'Do the following.']) assert.ok(S.patience(t, 0.95) >= 1.8 && !S.unfinished(t), t)
  for (const t of ['What is this called?', 'Tell me what that bird is called.', 'First open my downloads, then delete the old files.', 'Who was the first man on the moon?', 'What is the first step?']) assert.ok(S.patience(t, 0.95) <= 0.7, t)
  pass('"um" and "like" are thinking and not a request')
  // What the microphone hears of the voice itself is taken out, and only then it is asked whether the person said something.
  { const v = 'I apologize, sir. After extensive searching, I was unable to find a player with that name. Shall I look on another site, or would you like to spell it for me?'
    for (const [t, front, both = front] of [["I apologize, sir, after the extensive. Alright, let's do it.", "Alright, let's do it."], ['After extensive search I was unable to find a player with that', ''], ['Extensive searching. No, stop.', 'No, stop.'], ['I apologize, sir, after extensive searching I was unable. No, his name is Unit.', 'No, his name is Unit.'], ['The name is Unit. I was unable to find a player with that name.', 'The name is Unit. I was unable to find a player with that name.', 'The name is Unit.'], ['No, look on another site.', 'No, look on another site.'], ['Open my mail and read it to me.', 'Open my mail and read it to me.'], ['I was wondering whether you can open it', 'I was wondering whether you can open it']]) { assert.equal(S.person(t, v), front, t); assert.equal(S.person(t, v, true), both, t) } }
  // A person who takes up its words keeps them. Numbers are heard in many ways, and a single word that fits is only chance.
  { const w = 'It takes warmth from the air outside and carries it into the house, sir. Your folder holds 214 files.'
    for (const [t, want] of [['The air outside is too cold for that.'], ['How does it carry it into the house?'], ['What do you mean by the air outside?'], ['It takes warmth from the air out. And make it short.', 'And make it short.'], ['Your folder holds two hundred five.', ''], ['Your folder holds 200 and also open YouTube.', 'and also open YouTube.'], ["It takes warmth from the air outside and can't.", ''], ['into the house. Stop.', 'Stop.']]) assert.equal(S.person(t, w, true), want ?? t, t) }
  { const lines = [], halts = [], puts = [], w = make({ record: (x) => lines.push(x), halt: (sid) => halts.push(sid) }); w.put = async (t, over) => (puts.push([t, over]), { sid: 's1' }); await w.sync(); const said = (k) => w.log.filter((x) => x[0] === 'say').slice(k).map((x) => x[1])
    const say = async (text, why = 'button', part = 1) => { w.text = text; await w.heard({ what: 'open', why }); await w.heard({ what: 'begin', why }); await w.heard({ what: 'pause', sound: Buffer.alloc(32000), part, why }); await w.heard({ what: 'said', sound: Buffer.alloc(32000), part, why }) }
    // Only "um": nothing is sent.
    await w.talk(); await say('Um, like'); assert.equal(puts.length, 0); assert.equal(w.phase, 'idle')
    // The first sentence is told while the rest is still being written.
    await w.talk(); assert.equal(w.level('s1', 'chat', 2), 2, 'a typed request thinks as long as before'); await say('What is the capital of Australia?'); assert.deepEqual(puts, [['What is the capital of Australia?', false]]); w.event('start', 's1')
    assert.equal(w.level('s1', 'chat', 2), 0); assert.equal(w.level('s1', 'work', 3), 1); assert.equal(w.thought('s1'), undefined); assert.equal(w.follow('other'), undefined)
    const messages = [{ role: 'user', content: 'typed' }, { role: 'user', content: 'What is the capital of Australia?' }]; assert.equal(w.aloud('s1', messages), true); assert.equal(messages[0].content, 'typed'); assert.match(messages[1].content, /^What is the capital of Australia\?\n\n<system-reminder>The person said this aloud/)
    let give = w.follow('s1'); give({ text: 'It is Canb' }); await wait(20); assert.equal(said().length, 0); give({ text: 'erra. Many people' }); await until(() => said().length); assert.deepEqual(said(), ['It is Canberra, sir.']); assert.equal(last(w, 'page')[1], 'play', 'more is to come')
    w.from('playing', w.turn); assert.equal(w.phase, 'speaking'); give({ text: ' think of Sydney.' }); give({ end: true }); w.event('complete', 's1'); await until(() => last(w, 'page')[1] === 'last'); assert.deepEqual(said(), ['It is Canberra, sir.', 'Many people think of Sydney.'])
    // Then it goes on without the name, "okay" is no request, and "that's all" ends it.
    w.from('ended', w.turn); assert.equal(w.phase, 'listening'); await say('And of Austria?', 'again'); assert.equal(puts.at(-1)[0], 'And of Austria?'); w.event('start', 's1'); give = w.follow('s1'); give({ text: 'Vienna. ' }); give({ end: true }); w.event('complete', 's1'); await until(() => last(w, 'page')[1] === 'last'); w.from('playing', w.turn); w.from('ended', w.turn)
    await say('Okay.', 'again'); assert.equal(puts.length, 2); assert.equal(w.phase, 'idle')
    // The person goes on after it was sent: the chat stops, and both parts are one request.
    await w.talk(); await say('Can you look up the weather in.'); w.event('start', 's1'); w.log.length = 0; w.text = 'um'; await w.heard({ what: 'begin', why: 'on' }); await w.heard({ what: 'sofar', sound: Buffer.alloc(9), why: 'on' }); assert.equal(w.phase, 'thinking'); assert.ok(w.person, 'the voice waits while somebody talks')
    w.text = 'Chicago for tomorrow'; w.breath = 0; await w.heard({ what: 'sofar', sound: Buffer.alloc(9), why: 'on' }); assert.equal(w.phase, 'listening'); assert.deepEqual(halts, ['s1']); w.event('stop', 's1')
    await w.heard({ what: 'pause', sound: Buffer.alloc(9), part: 4, why: 'on' }); await w.heard({ what: 'said', sound: Buffer.alloc(9), part: 4, why: 'on' }); assert.deepEqual(puts.at(-1), ['Can you look up the weather in Chicago for tomorrow', true]); assert.deepEqual(w.asked.get('s1'), ['Can you look up the weather in Chicago for tomorrow'])
    // A real job is not stopped by it: the words are a request of their own.
    w.event('start', 's1'); give = w.follow('s1'); give({ text: 'Let me look.' }); give({ tool: 'run_python' }); give({ end: true }); await until(() => said().length); assert.deepEqual(said(), ['Let me look, sir.']); w.text = 'And in Boston too.'; w.breath = 0; await w.heard({ what: 'pause', sound: Buffer.alloc(9), part: 5, why: 'on' }); assert.equal(halts.length, 1); assert.equal(w.words, 'And in Boston too.'); w.stop(); w.event('complete', 's1')
    // Looking something up can be done again, so more words still join it.
    w.event('start', 's1'); await w.talk(); await say('Look up the weather in Boston.'); w.event('start', 's1'); give = w.follow('s1'); give({ tool: 'web_search' }); assert.ok(w.thought('s1') < 100, 'after the first tool it thinks only for a moment'); assert.equal(w.thought('other'), undefined); w.text = 'And in Chicago too.'; w.breath = 0; await w.heard({ what: 'pause', sound: Buffer.alloc(9), part: 6, why: 'on' }); assert.equal(w.words, 'Look up the weather in Boston. And in Chicago too.'); assert.equal(halts.length, 2); w.stop(); w.event('stop', 's1'); halts.pop()
    // It answers, looks once more and answers again. What was heard already is not said again, and what comes on top is.
    { const from = said().length, put = w.put; w.put = (...a) => (w.event('start', 's1'), put(...a)); await w.talk(); await say('When does it open?'); w.put = put
      for (const [text, tool] of [['It opens at nine. It is a small shop.', 'web_search'], ['It opens at nine. It is a small shop. It closes at five.']]) { give = w.follow('s1'); give({ text }); if (tool) give({ tool }); give({ end: true }); await wait(30) }
      w.event('complete', 's1'); await until(() => last(w, 'page')[1] === 'last'); assert.deepEqual(said(from), ['It opens at nine, sir.', 'It is a small shop.', 'It closes at five.']); w.from('playing', w.turn); w.from('ended', w.turn) }
    // "Milk has been added to your notes" is written first, and the step that adds it comes behind it. Seen in a test: it was heard, and then the window asked for permission.
    { const job = async (question, ...steps) => {
        const from = said().length, put = w.put, own = new Set(M.fixed({ style: w.options.voiceStyle, call: w.call }).flatMap((t) => S.sentences(t))), heard = () => said(from).filter((s) => !own.has(s)).map((s) => s.replace(', sir', '')), after = []; w.put = (...a) => (w.event('start', 's1'), put(...a)); await w.talk(); await say(question); w.put = put
        for (const [ask, ...step] of steps) { give = w.follow('s1'); for (const x of step) give(x); give({ end: true }); if (ask) w.event('approval', 's1'); await wait(60); after.push(heard().length) }
        w.event('complete', 's1'); await until(() => last(w, 'page')[1] === 'last'); w.from('playing', w.turn); w.from('ended', w.turn); await w.stop(); return [heard(), after]
      }
      const add = 'Add milk to my notes.', claim = { text: 'Milk has been added to your notes.' }, edit = { tool: 'edit' }
      assert.deepEqual(await job(add, ['', { tool: 'read' }], ['ask', claim, edit], ['', { did: true }, { text: 'It stands at the end.' }]), [['Milk has been added to your notes.', 'It stands at the end.'], [0, 0, 2]], 'only when it has worked')
      assert.deepEqual(await job(add, ['ask', claim, edit], ['', { did: false }, { text: 'The file could not be changed.' }]), [['The file could not be changed.'], [0, 1]], 'never, when it has not')
      assert.deepEqual(await job(add, ['', claim, edit], ['', { did: true }, { text: 'Milk has been added to your notes. Anything else on the list stays.' }]), [['Milk has been added to your notes.', 'Anything else on the list stays.'], [0, 2]], 'and only once')
      assert.deepEqual(await job(add, ['', claim, edit], ['', { text: 'The task is not finished.' }]), [['The task is not finished.'], [0, 1]], 'nobody knows how it went')
      // One such sentence is enough. What stands in it for the first time is told.
      assert.deepEqual(await job(add, ['', claim, edit], ['', { did: true }, { text: 'Done, sir. The file notes.txt has been updated with the change. Tea has been added too.' }]), [['Milk has been added to your notes.', 'Tea has been added too.'], [0, 2]])
      assert.deepEqual(await job(add, ['', { text: 'Milk has been added to your notes. Your list has been saved in the project.' }, edit], ['', { did: true }, { text: 'Done.' }]), [['Milk has been added to your notes.'], [0, 1]], 'one sentence stands for a step')
      assert.deepEqual(await job(add, ['', { text: 'Added milk to your notes.' }, edit], ['', { did: true }, { text: 'Milk has been added to your notes file.' }]), [['Added milk to your notes.'], [0, 1]], 'fewer words, and still only once')
      { const both = 'Set the gym in December to 35 in my budget and in my plan.', short = 'Set the gym in December to 35.'
        assert.deepEqual(await job(both, ['', { text: short }, edit], ['', { did: true }, edit], ['', { did: true }, { text: 'Done, sir.' }]), [[short, 'Done.'], [0, 1, 2]], 'once for each step')
        assert.deepEqual(await job(both, ['', { text: 'The gym in December has been set to 35.' }, edit], ['', { did: true }, edit], ['', { did: true }, { text: short }]), [['The gym in December has been set to 35.', short], [0, 1, 2]]) }
      assert.deepEqual(await job('Write me a recipe for bread.', ['', { text: 'Set the oven to 220 degrees. ' }, { tool: 'read' }], ['', { text: 'Then bake it.' }]), [['Set the oven to 220 degrees.', 'Then bake it.'], [1, 2]], 'a step of a recipe waits for nothing')
      assert.deepEqual(await job(add, ['', { text: 'I shall add it, sir.' }, edit], ['', { did: true }, { text: 'Done.' }]), [['I shall add it.', 'Done.'], [1, 2]], 'what is about to come is told at once')
      assert.deepEqual(await job(add, ['', { text: 'Your notes have been opened. They hold three lines.' }, { tool: 'read' }], ['', { did: false }, claim, edit], ['', { did: true }, { text: 'It is the last line.' }]), [['Milk has been added to your notes.', 'It is the last line.'], [0, 0, 2]], 'a look has done nothing')
      // What the app says beside a step is so, and it is told at once. "Done" behind the next step is about that one, and behind a mere look it is no news.
      const made = 'I made a copy of my budget, and it is called plan.', two = 'Make a copy of my budget, call it plan and set the gym to 35 in it.', first = ['', { tool: 'pwsh' }], second = ['', { did: true }, { sure: true }, { text: made }, { tool: 'read' }]
      assert.deepEqual(await job(two, first, second, ['', { did: false }, edit], ['', { did: true }, { text: 'Done, sir.' }]), [[made, 'Done.'], [0, 1, 1, 2]])
      assert.deepEqual(await job(two, first, second, ['', { did: false }, { text: 'The gym in December has been set to 35.' }, edit], ['', { did: true }, { text: 'Done, sir. The file has been updated.' }]), [[made, 'The gym in December has been set to 35.'], [0, 1, 1, 2]])
      assert.deepEqual(await job(two, first, second, ['', { did: false }, { text: 'Done, sir. It holds 35 for the gym.' }]), [[made, 'It holds 35 for the gym.'], [0, 1, 2]])
      assert.deepEqual(await job(two, first, ['', { did: true }, { text: 'Done.' }, { tool: 'read' }], ['', { did: false }, edit], ['', { did: true }, { text: 'Done.' }]), [['Done.'], [0, 0, 0, 1]], 'the model itself is not believed before a look')
      // Of several steps at once every one has to work.
      { const { did } = require('../app/asked-enough.cjs'), c = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }), t = (id, content) => ({ role: 'tool', tool_call_id: id, content }), go = (calls, ...results) => did([{ role: 'user', content: add }, { role: 'assistant', content: '', tool_calls: calls }, ...results], ''), change = (id) => c(id, 'edit', { file_path: 'notes.txt', old_string: 'a', new_string: id })
        assert.equal(did([{ role: 'user', content: add }], ''), undefined); assert.equal(go([change('1'), change('2')], t('1', 'Updated.'), t('2', 'Updated.')), true); assert.equal(go([change('1'), change('2')], t('1', 'Updated.'), t('2', 'Error: not found')), false)
        assert.equal(go([c('1', 'read', { file_path: 'notes.txt' }), change('2')], t('1', 'a'), t('2', 'Updated.')), true); assert.equal(go([c('1', 'grep', { pattern: 'a' })], t('1', 'a')), false); assert.equal(go([c('1', 'pwsh', { command: 'Remove-Item a.txt' })], t('1', '(no output)')), true)
        assert.equal(did([{ role: 'user', content: add }, { role: 'assistant', content: '', tool_calls: [change('1')] }, t('1', 'Updated.'), { role: 'user', content: 'And now?' }], ''), undefined, 'the steps of an earlier request do not count') }
      // Where no step follows, it is told as well: at the end of the step, or as soon as more stands below it. A question about the past does not wait at all.
      assert.deepEqual(await job('Yes, please.', ['', claim]), [['Milk has been added to your notes.'], [1]])
      for (const [question, text, n] of [[add, 'Milk has been added to your notes. ', 0], [add, 'Milk has been added to your notes.\n\nIt', 1], ['What did you change?', 'Milk has been added to your notes. It', 1], ['Write me a story about milk and read it to me.', 'Milk has been added to your notes. It', 1]]) { const from = said().length, put = w.put; w.put = (...a) => (w.event('start', 's1'), put(...a)); await w.talk(); await say(question); w.put = put; give = w.follow('s1'); give({ text }); await wait(60); assert.equal(said(from).length, n, question + ' ' + text); give({ end: true }); w.event('complete', 's1'); await until(() => last(w, 'page')[1] === 'last'); assert.equal(said(from)[0], 'Milk has been added to your notes, sir.'); w.from('playing', w.turn); w.from('ended', w.turn); await w.stop() } }
    // Talking over the voice: "uh-huh" and its own echo change nothing, a real sentence stops it.
    await w.talk(); await say('Tell me a story.'); w.event('start', 's1'); give = w.follow('s1'); give({ text: 'Once there was a small house in the woods. And' }); await until(() => last(w, 'page')[1] === 'play'); w.from('playing', w.turn)
    for (const t of ['Uh-huh.', 'there was a small house in', 'um like']) { w.text = t; await w.heard({ what: 'aside', sound: Buffer.alloc(9), from: 3, live: true }); assert.equal(w.phase, 'speaking', t) }
    w.text = 'no make it about a dog'; await w.heard({ what: 'aside', sound: Buffer.alloc(9), from: 3, live: true }); assert.equal(w.phase, 'listening'); assert.deepEqual(last(w, 'ear')[2], { open: 'again', from: 3, more: true }); assert.equal(halts.length, 2); w.event('stop', 's1'); await say('No, make it about a dog.', 'again'); assert.deepEqual(puts.at(-1), ['Tell me a story. No, make it about a dog.', true], 'into the first words of the answer: one request')
    // Later on, it is a request of its own.
    w.event('start', 's1'); give = w.follow('s1'); give({ text: 'Once there was a dog. And' }); await until(() => last(w, 'page')[1] === 'play'); w.from('playing', w.turn); w.now.heard -= 5000; w.text = 'what was its name'; await w.heard({ what: 'aside', sound: Buffer.alloc(9), from: 3, live: true }); w.event('stop', 's1'); await say('What was its name?', 'again'); assert.deepEqual(puts.at(-1), ['What was its name?', true]); w.stop(); w.event('complete', 's1'); await wait(20); assert.ok(!w.telling && w.phase === 'idle', 'after Stop the answer is not told either')
    // "Stop" is silence at once, and the answer is still written to its end. What follows in the same breath is a request, without the "stop".
    for (const [t, want] of [['Stop.'], ['Stop. How many files were clean?', 'How many files were clean?']]) {
      const n = puts.length, h = halts.length; await w.talk(); await say('Tell me about the scan.'); w.event('start', 's1'); give = w.follow('s1'); give({ text: 'The scan is finished. And' }); await until(() => last(w, 'page')[1] === 'play'); w.from('playing', w.turn); w.now.heard -= 5000
      w.text = 'Stop.'; await w.heard({ what: 'aside', sound: Buffer.alloc(9), from: 3 }); assert.equal(w.phase, 'listening', t); assert.equal(halts.length, h, 'stop is said to the voice, not to the chat'); await say(t, 'again'); assert.equal(puts.length, n + 1 + !!want)
      if (want) { assert.deepEqual(puts.at(-1), [want, true]); w.stop() } else { w.event('complete', 's1'); await wait(20) }
      assert.ok(!w.telling && w.phase === 'idle', t); w.asked.clear(); w.live.clear() }
    // Each request left one line of times, and no sound.
    const told = lines.find((x) => x.text === 'What is the capital of Australia?'); assert.equal(told.end, 'told'); for (const k of ['sent', 'put', 'start', 'word', 'sentence', 'sound']) assert.ok(Number.isInteger(told[k]) && told[k] < 5000, k + ' ' + told[k]); assert.equal(told.pauses.length, 1); assert.ok(lines.some((x) => x.joined === 1)); assert.ok(lines.every((x) => JSON.stringify(x).length < 1500)); w.close() }
  pass('a talk flows: the answer begins with its first sentence, more words join the request, and it goes on without the name')
  // The model has left the memory after ten quiet minutes. It comes back as soon as somebody is listened to, and the natural voice goes onto the card behind it.
  { let come, there = false, roused = 0; const loads = [], w = make({ options: { voiceKind: 'natural' }, card: () => there, rouse: () => { roused++; return there ? undefined : new Promise((r) => { come = r }) } })
    w.big = { state: 'free', jobs: new Map(), load: async () => { loads.push(w.phase) }, stop() {}, rest() {}, kill() {}, free: async () => {} }
    await w.sync(); await w.heard({ what: 'wake' }); assert.equal(roused, 0); await w.heard({ what: 'open', why: 'name' }); assert.equal(roused, 1); assert.deepEqual(loads, [], 'the model takes its place first'); there = true; come(); await wait(5); assert.deepEqual(loads, ['listening'])
    // Nobody said anything, and the talk is over before the model is there: then the voice has nothing to do on the card.
    there = false; await w.heard({ what: 'open', why: 'name' }); await w.heard({ what: 'nothing', why: 'name' }); there = true; come(); await wait(5); assert.equal(loads.length, 1); w.rouse = async () => { throw Error('no room') }; await w.heard({ what: 'open', why: 'name' }); await wait(5); assert.equal(w.problem, '', 'the request itself says what is wrong'); w.close() }
  pass('a model that sleeps wakes up with the name')
  // "One moment, sir" is kept as sound. So it comes at once and in the natural voice, also while the model and the program of that voice are still loading.
  { const { Lines } = require('../app/voice/lines.cjs'), manner = require('../app/voice/manner.cjs'), store = path.join(dir, 'lines'), pcm = (t) => Buffer.alloc(Math.round(t.length * 1700) * 2, 1), files = () => fs.readdirSync(store).sort()
    // Only a sound that is understood is kept, and it is tried twice. Somebody who talks comes first.
    { const made = [], l = new Lines(store, { good: (t, got) => t === got }), by = { free: () => made.length < 9, say: async (t) => (made.push(t), t === 'Three.' ? Buffer.alloc(9e6) : t !== 'Four.' && pcm(t)), hears: async () => (made.at(-1) === 'Two.' ? 'Tooth.' : made.at(-1)) }, all = ['One.', 'Two.', 'Three.', 'Four.']
      await l.make(all, by); assert.deepEqual(all.map((t) => l.has(t)), [true, false, false, false]); assert.ok(l.get('One.').equals(pcm('One.'))); await l.make(all, by); await l.make(all, by); assert.equal(made.length, 7); await l.make(['Five.', 'Six.', 'Seven.'], by); assert.deepEqual(files(), [path.basename(l.at('Five.'))], 'what is not said any more goes, and it ends when somebody talks')
      assert.ok(new Lines(store, { of: () => 'another voice' }).at('Five.') !== l.at('Five.')) }
    let ready = false, come, rests = 0, busy = true
    const w = make({ options: { voiceKind: 'natural' }, card: () => true, calm: () => !busy, store, rouse: () => (ready ? undefined : new Promise((r) => { come = r })), ask: async () => 'NOTHING' }), fixed = manner.fixed({ style: 'butler', call: 'sir' })
    w.big = { state: 'ready', mark: () => 'v1', jobs: new Map(), load: async () => { await until(() => ready); w.big.state = 'ready' }, say: async (t, f) => { await w.big.load(); w.log.push(['say', t, 'natural']); w.text = t.replace(', sir', ''); f(pcm(t)); return { end: 'ok' } }, stop() {}, rest() { rests++ }, kill() {}, free: async () => {} }
    await w.sync(); ready = true; await w.rehearse(); assert.ok(!files().some((f) => f === path.basename(w.kept.at(fixed[0]))), 'not while the model works'); busy = false
    const later = w.later; w.later = (f, ms) => later(f, Math.min(ms, 5)); w.quiet(); await until(() => fixed.every((t) => w.knows(t))); await until(() => !w.kept.busy); assert.equal(files().length, fixed.length); assert.equal(rests, 2, 'then it leaves the card as before'); w.later = later
    const said = () => w.log.filter((x) => x[0] === 'say').map((x) => x.slice(1)), played = () => w.log.filter((x) => x[1] === 'play').length
    const ask = async (text) => { w.text = text; await w.talk(); await w.heard({ what: 'open', why: 'button' }); w.log.length = 0; await w.heard({ what: 'pause', sound: Buffer.alloc(32000), part: 1, why: 'button' }); await w.heard({ what: 'said', sound: Buffer.alloc(32000), part: 1, why: 'button' }); w.event('start', 's1'); return w.follow('s1') }
    const end = async (give, text) => { give({ text }); give({ end: true }); w.event('complete', 's1'); await until(() => last(w, 'page')[1] === 'last'); w.event('start', 's1'); w.event('stop', 's1'); w.stop() }
    // The app looks at the drive. The voice is not on the card, and the word comes all the same. The answer waits for the same voice.
    ready = false; w.big.state = 'free'; { const give = await ask('How much space is on my drive?'), from = Date.now(); give({ look: true }); await until(() => played()); assert.ok(Date.now() - from < 400); assert.deepEqual(said(), []); w.later(() => { ready = true; come() }, 1500); await end(give, 'You have 212 GB free.'); assert.deepEqual(said(), [['You have 212 gigabytes free.', 'natural']]) }
    // After a break the model itself is still on its way. A short word comes before anybody knows whether the app has to look, and an emergency is still said behind it.
    ready = false; w.big.state = 'free'; { const give = await ask('My son is choking.'), from = Date.now(); await until(() => played()); const took = Date.now() - from; assert.ok(took > 400 && took < 1500, took); ready = true; come(); give({ alarm: true }); await until(() => played() > 2); assert.ok(w.now.told.includes('emergency services'), w.now.told); await end(give, 'Give five back blows.') }
    // Is the voice not on the card for lack of room, then the light voice says all of it, also what the other one knows by heart.
    { const load = w.big.load; w.big.state = 'free'; w.big.load = async () => { throw Error('no room') }; const give = await ask('How do I tie a tie?'); give({ text: 'Cross the ends and pull one through.\n\n' + Array.from({ length: 6 }, (_, i) => `${i + 1}. Fold number ${i + 1} goes over the other end of it.`).join('\n') }); await until(() => said().length > 1); assert.ok(said().every((x) => x[1] === 'Hugh') && /on your screen/.test(said().at(-1)[0]), JSON.stringify(said())); w.big.load = load; await end(give, '') }
    w.close()
    // Without these sentences the natural voice is not hurried: the light voice would have to begin, and then it would tell all of the answer.
    ready = false; const x = make({ options: { voiceKind: 'natural' }, card: () => false, rouse: () => new Promise(() => {}) }), y = make({ rouse: () => new Promise(() => {}) }); for (const v of [x, y]) { await v.sync(); await v.talk(); await v.heard({ what: 'open', why: 'button' }); v.log.length = 0; await v.heard({ what: 'said', sound: Buffer.alloc(32000), part: 1, why: 'button' }); v.event('start', 's1') }
    await wait(900); assert.ok(!last(x, 'say') && last(y, 'say'), 'the light voice is always at hand'); x.close(); y.close() }
  pass('what it knows by heart comes at once, in the same voice')
  // The natural voice says the sentences of a summary in one go, so that they sound like one person. A slow model does not keep it silent.
  { const w = make({ options: { voiceKind: 'natural' }, card: () => true, ask: async () => 'NOTHING' }); await w.sync(); const long = (sec) => Buffer.alloc(sec * 48000)
    w.big = { state: 'ready', jobs: new Map(), load: async () => {}, say: async (t, f) => (w.log.push(['say', t, 'natural']), f(long(t.length / 15)), { end: 'ok' }), stop() {}, rest() {}, kill() {}, free: async () => {} }
    const said = () => w.log.filter((x) => x[0] === 'say').map((x) => x[1]), start = async () => { w.text = 'How long is the flight?'; await w.talk(); await w.heard({ what: 'open', why: 'button' }); w.log.length = 0; await w.heard({ what: 'pause', sound: Buffer.alloc(32000), part: 1, why: 'button' }); await w.heard({ what: 'said', sound: Buffer.alloc(32000), part: 1, why: 'button' }); w.event('start', 's1'); return w.follow('s1') }
    const tell = async (parts, ms) => { const give = await start(); for (const t of parts) { give({ text: t }); await wait(ms) } give({ end: true }); w.event('complete', 's1'); await until(() => last(w, 'page')[1] === 'last'); w.stop(); return said() }
    assert.deepEqual(await tell(['It takes 7 hours. ', 'You land at 9 AM. ', 'Bring a coat.\n\n', 'The rest is only for reading. '.repeat(12), 'And more.'], 40), ['It takes 7 hours, sir. You land at 9 AM. Bring a coat.'])
    // The empty line below the summary ends the waiting, and a slow model is not waited for.
    for (const parts of [['It takes 7 hours.\n\n'], ['It takes ', '7 hours. You ']]) { const give = await start(); for (const t of parts) { await wait(parts.length > 1 ? 400 : 0); give({ text: t }) } const from = Date.now(); await until(() => said().length); assert.ok(Date.now() - from < 500, `${parts} ${Date.now() - from}`); assert.deepEqual(said(), ['It takes 7 hours, sir.']); give({ end: true }); w.event('complete', 's1'); await until(() => last(w, 'page')[1] === 'last'); w.stop() }
    const slow = await tell(['It takes 7 hours. ', 'You land at 9 AM. ', 'Bring a coat. '], 1100); assert.equal(slow[0], 'It takes 7 hours, sir.', 'it does not wait longer than a moment'); assert.equal(slow.join(' '), 'It takes 7 hours, sir. You land at 9 AM. Bring a coat.'); w.close() }
  pass('the natural voice says a summary in one go')
  // The summary first, then what else matters, and all of it when the person asks for that.
  { const lines = [], puts = [], asks = [], w = make({ record: (x) => lines.push(x), answer: async () => shown, ask: async (m) => { asks.push(m); if (w.busy) throw Error('busy'); return w.add } }); w.put = async (t) => (puts.push(t), { sid: 's1' }); await w.sync()
    const said = () => w.log.filter((x) => x[0] === 'say').map((x) => x[1]), say = async (text, why = 'button') => { w.text = text; await w.heard({ what: 'pause', sound: Buffer.alloc(32000), part: 1, why }); await w.heard({ what: 'said', sound: Buffer.alloc(32000), part: 1, why }) }
    const done = async () => { await until(() => last(w, 'page')[1] === 'last'); w.from('playing', w.turn); w.from('ended', w.turn) }
    const shown = 'Two of the 340 files are a problem.\n\n| File | Finding |\n|---|---|\n| setup.exe | in quarantine |\n\n- The scan took 41 seconds.\n- Do not open notes.docm.\n'
    const tell = async (question, answer, late) => { await w.talk(); await w.heard({ what: 'open', why: 'button' }); w.log.length = 0; await say(question); w.event('start', 's1'); const give = w.follow('s1'); if (w.tool) give({ tool: w.tool }); for (let i = 0; i < answer.length; i += 5) give({ text: answer.slice(i, i + 5) }); give({ end: true }); if (late) { await until(() => said().length); await wait(30); w.till = Date.now() - late }; w.event('complete', 's1'); await done(); return said() }
    w.add = 'Do not open notes.docm.'; assert.deepEqual(await tell('What did the scan find?', shown), ['Two of the 340 files are a problem, sir.', 'Do not open notes.docm.']); assert.equal(asks.length, 1)
    // Still listening after the answer. The rest is read from the chat: nothing is sent, and the model is not asked.
    w.log.length = 0; await say('Read me the rest.', 'again'); await done(); assert.deepEqual(said(), ['The scan took 41 seconds.', 'The rest is on your screen, sir.']); w.log.length = 0; await say('Read me all of it.', 'again'); await done(); assert.equal(said().join(' '), 'Two of the 340 files are a problem. The scan took 41 seconds. Do not open notes.docm. The rest is on your screen, sir.'); w.log.length = 0; await say('Read me the rest.', 'again'); await done(); assert.deepEqual(said(), ['That was all of it, sir.']); assert.equal(puts.length, 1); assert.equal(asks.length, 1)
    w.busy = true; assert.deepEqual(await tell('What did the scan find?', shown), ['Two of the 340 files are a problem, sir.', 'The rest is on your screen.']); w.busy = false
    // It was silent for a while because the answer on the screen is long. What comes then is announced.
    { const [a, ...b] = await tell('What did the scan find?', shown, 4000); assert.equal(a, 'Two of the 340 files are a problem, sir.'); assert.match(b.join(' '), /^(?:There is )?one more thing, sir\. Do not open notes\.docm\.$/i) }
    assert.equal((await tell('What did the scan find?', shown, 1000))[1], 'Do not open notes.docm.')
    w.add = 'NOTHING'; w.tool = 'glob'; { const [, ...b] = await tell('Which files are a problem?', shown, 4000); assert.match(b.join(' '), /^(?:The list is|You will find the list) on your screen\.$/) } w.tool = ''
    // Who asks how to do something hears where the steps are while they are still being written, and only once.
    { const cars = 'Connect both cars with cables, then start them.\n\n', steps = `**Step 1**\nFasten the red clamp to the plus pole of the empty battery first. ${Array.from({ length: 9 }, (_, i) => `Clamp ${i + 1} goes to the pole that carries number ${i + 1}. `).join('')}`
      for (const [question, n] of [['How do I jump start a car?', 2], ['Who made the first jump cable?', 1]]) { await w.talk(); await w.heard({ what: 'open', why: 'button' }); w.log.length = 0; await say(question); w.event('start', 's1'); const give = w.follow('s1'); give({ text: cars }); await until(() => said().length); await wait(30); assert.equal(said().length, 1, 'nothing below it is written yet'); for (const x of steps.match(/.{1,9}/gs)) give({ text: x }); await wait(60); assert.equal(said().length, n, question); if (n > 1) assert.match(said()[1], /exact steps (?:are )?on your screen\.$/); give({ end: true }); w.event('complete', 's1'); await done(); assert.equal(said().length, n, 'it is said once') } }
    // Only an answer about the things of the person is looked through for more than a warning.
    { const facts = 'Bees make honey.\n\n- One hive makes about 25 pounds a year.\n- A bee lives for six weeks in the summer months.'; asks.length = 0; w.add = 'One hive makes about 25 pounds a year.'; assert.deepEqual(await tell('What do bees make?', facts), ['Bees make honey, sir.']); assert.equal(asks.length, 0); w.tool = 'read_document'; assert.deepEqual(await tell('What does the paper say?', facts), ['Bees make honey, sir.', 'One hive makes about 25 pounds a year.']); assert.equal(asks.length, 1); w.tool = '' }
    // What the app itself found wrong comes right behind the summary, without a question to the model about it. A question still comes last, also where nothing was told along the way.
    { const png = 'All twelve photos are PNG files now.', wrong = '> **Not confirmed:** the last command stopped with an error (PermissionError), so part of this may not be done.', but = 'But the last command stopped with an error, so part of this may not be done.'; asks.length = 0; w.tool = 'run_python'; w.add = 'NOTHING'
      assert.deepEqual(await tell('Turn my photos into PNG files.', `${png}\n\n${wrong}`), ['All twelve photos are PNG files now, sir.', but]); assert.equal(asks.length, 0); assert.deepEqual(await tell('Turn my photos into PNG files.', `${png}\n\n${wrong}`, 4000), ['All twelve photos are PNG files now, sir.', but], 'no "one more thing" ahead of it')
      assert.deepEqual(await tell('Turn my photos into PNG files.', `${png}\n\nShall I delete the old ones?\n\n${wrong}`), ['All twelve photos are PNG files now, sir.', but, 'Shall I delete the old ones?'])
      const { answer } = w, late = async (add) => { w.add = add; w.answer = async () => `${png}\n\n${wrong}`; await w.talk(); await w.heard({ what: 'open', why: 'button' }); w.log.length = 0; await say('Turn my photos into PNG files.'); w.event('start', 's1'); w.event('complete', 's1'); await done(); w.answer = answer; return said().join(' ') }
      assert.equal(await late(png), `All twelve photos are PNG files now, sir. ${but}`); assert.equal(await late(`${png} Shall I delete the old ones?`), `All twelve photos are PNG files now, sir. ${but} Shall I delete the old ones?`); assert.ok(asks.length && !/Not confirmed/.test(JSON.stringify(asks)), 'the model has nothing to do with it'); w.tool = ''
      // Whoever wants to hear all of it has heard that as well.
      const all = await tell('Tell me a story about a fox.', `Once there was a fox.\n\n${wrong}`); assert.equal(all.filter((x) => /command stopped/.test(x)).length, 1, all.join(' | ')) }
    // A story is told in full.
    asks.length = 0; assert.deepEqual(await tell('Tell me a story about a fox.', 'Once there was a fox.\n\nIt was red.\n\nIt slept.'), ['Once there was a fox, sir.', 'It was red.', 'It slept.']); assert.equal(asks.length, 0)
    // While the answer is still being written, "read me all of it" begins it again and goes on to its end.
    await w.talk(); await w.heard({ what: 'open', why: 'button' }); w.log.length = 0; await say('What did the scan find?'); w.event('start', 's1'); const give = w.follow('s1'), n = puts.length; give({ text: shown.slice(0, 60) }); await until(() => said().length); w.from('playing', w.turn); w.log.length = 0; w.now.heard -= 5000; w.text = 'read me all of it'; await w.heard({ what: 'aside', sound: Buffer.alloc(9), from: 3, live: true }); await say('Read me all of it.', 'again'); give({ text: shown.slice(60) }); give({ end: true }); w.event('complete', 's1'); await done(); assert.deepEqual(said(), ['Two of the 340 files are a problem, sir.', 'The scan took 41 seconds.', 'Do not open notes.docm.']); assert.equal(puts.length, n, 'nothing is sent for it')
    const x = lines.find((l) => l.text === 'What did the scan find?'); assert.ok(x.told < x.of && Number.isInteger(x.rest), JSON.stringify(x)); w.close() }
  pass('a spoken answer is the summary and what else matters, and "read me all of it" reads it from the chat')
  // It hears itself: alone that changes nothing, and together with the person only the words of the person count.
  { const puts = [], w = make(); w.put = async (t, over) => (puts.push([t, over]), { sid: 's1' }); await w.sync(); const voice = 'I apologize, sir. After extensive searching, I was unable to find a player with that name.'
    const say = async (text, why) => { w.text = text; await w.heard({ what: 'begin', why }); await w.heard({ what: 'pause', sound: Buffer.alloc(32000), part: 1, why }); if (!last(w, 'ear')[2].drop) await w.heard({ what: 'said', sound: Buffer.alloc(32000), part: 1, why }) }
    const talk = async () => { await w.talk(); await w.heard({ what: 'open', why: 'button' }); await say('Find a player called Unit.', 'button'); w.event('start', 's1'); const give = w.follow('s1'); give({ text: voice + ' ' }); give({ end: true }); await until(() => w.log.filter((x) => x[0] === 'say').length >= 2); w.from('playing', w.turn); w.log.length = 0 }
    const aside = async (text, live = true) => { w.text = text; await w.heard({ what: 'aside', sound: Buffer.alloc(9), from: 3, live }) }
    await talk(); for (const t of ['I apologize sir', 'I apologize, sir, after the extensive', 'extensive searching I was unable to find a player. Yeah.']) { await aside(t); await aside(t, false); assert.equal(w.phase, 'speaking', t) }
    await aside("I apologize, sir, after the extensive. Alright, let's do it."); assert.equal(w.phase, 'listening'); await w.heard({ what: 'open', why: 'again' }); await until(() => w.words === "Find a player called Unit. Alright, let's do it."); await say("I apologize, sir, after the extensive. Alright, let's do it again.", 'again'); assert.deepEqual(puts.at(-1), ["Find a player called Unit. Alright, let's do it again.", true], 'its own words are no part of the request')
    // Later the voice is louder in the same sound than the person. What was understood of the person before stays.
    w.stop(); await talk(); await aside('I apologize, sir. Make it short, please.'); await w.heard({ what: 'open', why: 'again' }); await say('I apologize, sir. After the extensive.', 'again'); assert.deepEqual(puts.at(-1), ['Find a player called Unit. Make it short, please.', true])
    // A voice that is heard together with the person is not compared with the sound of the person.
    w.stop(); await talk(); w.his = async () => false; await aside('Make it short, please.'); assert.equal(w.phase, 'speaking', 'somebody else'); await aside('I apologize, sir. Make it short, please.'); assert.equal(w.phase, 'listening'); delete w.his
    w.stop(); await talk(); { const n = puts.length; await aside('I apologize, sir, stop.'); assert.equal(w.phase, 'listening', '"stop" is heard through it'); await w.heard({ what: 'open', why: 'again' }); await say('I apologize, sir, stop.', 'again'); assert.equal(w.phase, 'idle'); assert.equal(puts.length, n) }
    // Its last words, still in the room when it listens again. Later the same words come from the person.
    const end = async () => { await talk(); w.event('complete', 's1'); await until(() => last(w, 'page')?.[1] === 'last'); w.from('ended', w.turn); await w.heard({ what: 'open', why: 'again' }) }
    await end(); let n = puts.length; await say('find a player with that name', 'again'); assert.equal(puts.length, n); assert.equal(w.phase, 'listening'); assert.deepEqual(last(w, 'ear')[2], { empty: 1, drop: true }); w.stop()
    await end(); n = puts.length; await wait(750); await say('Find a player with that name.', 'again'); assert.equal(puts.length, n + 1); assert.equal(puts.at(-1)[0], 'Find a player with that name.'); w.close() }
  pass('it does not take its own voice for the person')
  // Without the name, only the person who asked before is listened to. The voice is a list of numbers here: [1, 0] is the person, [0, 1] a TV.
  { const puts = [], w = make(); w.parts.ready = (id) => id === 'who'; w.put = async (x) => (puts.push(x), { sid: 's1' }); let who = [1, 0]; const words = w.write; w.write = async (sound, file) => (file ? who : words()); await w.sync()
    const say = async (text, why) => { w.text = text; await w.heard({ what: 'pause', sound: Buffer.alloc(32000), part: 1, why }); if (w.phase === 'listening' && !last(w, 'ear')[2].drop) await w.heard({ what: 'said', sound: Buffer.alloc(32000), part: 1, why }) }
    const answered = async () => { w.event('start', 's1'); const give = w.follow('s1'); give({ text: 'It is Canberra. ' }); give({ end: true }); w.event('complete', 's1'); await until(() => last(w, 'page')[1] === 'last'); w.from('playing', w.turn) }
    await w.talk(); await w.heard({ what: 'open', why: 'button' }); await say('What is the capital of Australia?', 'button'); await until(() => w.caller); await answered()
    who = [0, 1]; w.text = 'and now the weather for you'; await w.heard({ what: 'aside', sound: Buffer.alloc(9), from: 3, live: true }); assert.equal(w.phase, 'speaking', 'a TV does not stop the voice')
    w.from('ended', w.turn); await w.heard({ what: 'open', why: 'again' }); await say('And now the weather for you.', 'again'); assert.equal(puts.length, 1); assert.deepEqual(last(w, 'ear')[2], { empty: 1, drop: true }); assert.equal(w.words, '')
    who = undefined; assert.equal(await w.his(Buffer.alloc(9)), undefined, 'too short to tell'); who = [0.9, 0.1]; w.log.length = 0; await say('And of Austria?', 'again'); assert.deepEqual(puts, ['What is the capital of Australia?', 'And of Austria?']); await answered()
    // A TV that never pauses closes the window. Somebody else who says the name is the person from then on.
    who = [0, 1]; w.from('ended', w.turn); await w.heard({ what: 'open', why: 'again' }); for (const length of [16000, 40000, 70000]) { w.breath = 0; await w.heard({ what: 'sofar', sound: Buffer.alloc(9), why: 'again', length }) } assert.equal(w.phase, 'idle')
    await w.heard({ what: 'wake' }); await w.heard({ what: 'open', why: 'name' }); assert.equal(w.caller, undefined); await say('Hey Alfred, stop the music in the kitchen.', 'name'); assert.equal(puts.length, 3); await until(() => w.caller); assert.deepEqual(w.caller, [0, 1]); w.close() }
  pass('somebody else in the room, or a TV, is not taken for the person')
  // With the switch off it is as before: one request, one answer, and the microphone rests.
  { const w = make({ options: { voiceFlow: false } }); await w.sync(); await w.talk(); await w.heard({ what: 'said', sound: Buffer.alloc(9), part: 1, why: 'button' }); assert.ok(!w.log.some((x) => x[0] === 'ear' && x[2].open === 'on')); w.event('complete', 's1'); await until(() => last(w, 'page')?.[1] === 'last'); w.from('playing', w.turn); w.from('ended', w.turn); assert.equal(w.phase, 'idle'); w.close() }
  pass('the talk only goes on where the person wants it')
  // No microphone: it is tried once and not again and again.
  for (const voiceWake of [true, false]) {
    let sets = 0
    const w = make({ options: { voiceWake }, page: async (from) => (w.from = from, { send: (m) => { if (m.do === 'set' && m.mic) { sets++; setImmediate(() => from('problem', 'No microphone was found.')) } }, close() {} }) })
    await w.sync(); await w.talk(); await wait(50)
    assert.ok(sets <= 3, 'asked for the microphone ' + sets + ' times'); assert.equal(w.phase, 'idle'); assert.equal(w.state().problem, 'No microphone was found.'); w.close()
  }
  v = make(); await v.sync(); v.light = () => ({ load: async () => {}, say: async () => { throw Error('The light voice stopped.') } }); v.asked.set('s1', ['x']); v.event('complete', 's1'); await until(() => last(v, 'note')); assert.equal(last(v, 'note')[1], 'The light voice stopped.'); assert.ok(!v.telling); v.close()
  pass('a missing microphone is said once, and a voice that fails is not silent about it')
  // The card belongs to the model.
  let freed = 0, room = false
  v = make({ options: { voiceKind: 'natural', voiceWake: false, voiceFlow: false }, card: () => room }); await v.sync(); assert.ok(!v.sheet, 'without the name, no microphone is open until the button is pressed')
  v.big = { state: 'free', jobs: new Map(), load: async () => { if (!room) throw Error('no room'); v.big.state = 'ready' }, say: async (t, f) => (v.log.push(['say', t, 'natural']), f(Buffer.alloc(4800)), { end: 'ok' }), stop() {}, rest() {}, kill() {}, free: async () => { freed++; v.big.state = 'free' } }
  await v.talk(); assert.ok(last(v, 'page')[2].mic !== false); await v.heard({ what: 'said', sound: Buffer.alloc(9), part: 1, why: 'button' }); await wait(5); assert.equal(v.log.findLast((x) => x[1] === 'set')[2].mic, false, 'the microphone closes after the request')
  v.event('complete', 's1'); await until(() => last(v, 'page')?.[1] === 'last'); assert.ok(v.log.filter((x) => x[0] === 'say').every((x) => x[2] === 'Hugh'), 'without room the light voice speaks')
  v.from('ended', v.turn); room = true; v.asked.set('s1', ['x']); v.log.length = 0; v.event('complete', 's1'); await until(() => last(v, 'page')?.[1] === 'last'); assert.ok(v.log.filter((x) => x[0] === 'say').every((x) => x[2] === 'natural'))
  v.from('playing', v.turn); assert.ok(v.held() && v.speaking()); await v.leave(); assert.equal(freed, 1); assert.equal(v.phase, 'idle'); assert.ok(!v.held())
  v.options.voice = false; await v.sync(); assert.ok(!v.ear && !v.sheet && last(v, 'page')[1] === 'close'); v.log.length = 0; await v.talk(); v.event('complete', 's1'); assert.ok(!last(v, 'say') && !last(v, 'ear'))
  pass('the natural voice makes room for the model, and off closes everything')
  const { Engine } = require('../app/engine.cjs'), engine = read('app', 'engine.cjs')
  assert.match(engine, /async start\(v, o\) \{\s*await this\.guest\?\.leave\(\)/); assert.match(engine, /if \(this\.guest\?\.speaking\(\)\) return 0/)
  const e = new Engine(() => {}, () => false); clearInterval(e.timer)
  Object.assign(e, { proc: {}, adaptive: true, sampleMemory: async () => { e.sampled = true; return 100 }, guest: { held: () => true } }); e.state = { loaded: true, backend: 'cuda', phase: 'Ready', hardware: { gpu: {} }, ctx: 65536 }
  await e.pulse(); assert.ok(!e.sampled && !e.state.resize, 'the memory of the voice is no reason for a shorter chat')
  pass('the voice never makes a chat shorter')

  // ---- less silence before an answer
  { const early = [], w = make({ soon: (t) => early.push(t) }); await w.sync()
    const hear = async (text, why = 'button') => { w.text = text; await w.heard({ what: 'open', why }); await w.heard({ what: 'begin', why }); await w.heard({ what: 'pause', sound: Buffer.alloc(32000), part: 1, why }) }
    await w.talk(); await hear('How does a mortgage work?'); assert.deepEqual(early, ['How does a mortgage work?'], 'most likely that is all of it')
    await hear('Open my downloads and'); await hear('Um, like'); assert.equal(early.length, 1, 'here more will come')
    const said = (text) => ({ role: 'user', content: text }), note = said('<system-reminder>\nTime sampled\n</system-reminder>'); w.mine.add('How does a mortgage work?')
    assert.equal(w.aloud('s1', [said('typed')]), false); assert.equal(w.aloud('s1', [said('How does a mortgage work?'), note]), true, 'a note of the app behind it is no request')
    assert.equal(w.aloud('s1', [said('How does a mortgage work?'), { role: 'assistant', content: 'So.' }, said('And typed')]), false, 'the last request counts')
    const two = [said('Is a mortgage a loan?'), said('How does a mortgage work?')]; w.mine.add('Is a mortgage a loan?'); w.aloud('s1', two); assert.deepEqual(two.map((m) => /yes or no/.test(m.content)), [true, false], 'each question brings its own note'); w.close() }
  // The whole way through the app, with a stand-in for the engine: what the model knows is answered without a thought, but only when it was asked aloud.
  { const { Bridge } = require('../app/provider.cjs'), { Engine } = require('../app/engine.cjs'), sent = [], text = (m) => (typeof m.content === 'string' ? m.content : m.content.map((x) => x.text).join('\n')); let letter = 'K', asked = 0, sure = -9, sign = [7], demands = 0, reply = 'So it is.'
    const server = require('node:http').createServer(async (q, r) => { let all = ''; for await (const x of q) all += x; sent.push(JSON.parse(all)); r.writeHead(200, { 'content-type': 'text/event-stream' }).end([reply].flat().map((x) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: typeof x === 'string' ? { content: x } : { tool_calls: [x] } }] })}\n\n`).join('') + `data: {"choices":[{"index":0,"delta":{},"finish_reason":"${typeof [reply].flat().at(-1) === 'string' ? 'stop' : 'tool_calls'}"}]}\n\ndata: [DONE]\n\n`) })
    await new Promise((r) => server.listen(0, '127.0.0.1', r))
    const e = new Engine(() => {}, () => false); Object.assign(e, { url: 'http://127.0.0.1:' + server.address().port, load: async () => {}, state: { ctx: 32768, loaded: true, capabilities: { hasThink: true } } })
    e.json = async (u, b) => (u === '/apply-template' ? { prompt: b.messages.map(text).join('\n') } : u === '/tokenize' ? { tokens: b.parse_special ? (b.content === '<tool_call>' ? sign : [1, 2, 3]) : { length: Math.ceil(b.content.length / 4) } } : (asked++, (demands += b.tools ? 1 : 0), { choices: [{ finish_reason: 'stop', message: { content: b.max_tokens === 1 ? letter : '' }, logprobs: { content: b.max_tokens === 1 ? [{ top_logprobs: [{ token: letter, logprob: -0.01 }] }] : [' April', ' 15', ' 1912'].map((token) => ({ token, logprob: sure })) } }] }))
    const home = path.join(dir, 'home'), work = path.join(dir, 'work'); fs.mkdirSync(home); fs.mkdirSync(work)
    const bridge = new Bridge(e, () => ({ mode: 'work', quant: 'auto', backend: 'auto', ctx: 32768, level: 1, max: 4096, idle: 10 }), home, work); await bridge.listen(); let aloud = true; bridge.aloud = () => aloud
    const tools = ['read', 'glob', 'run_python'].map((name) => ({ type: 'function', function: { name, description: name, parameters: { type: 'object', properties: { file_path: { type: 'string' } } } } })), post = (route, sid, body = '') => fetch(`http://127.0.0.1:${bridge.port}${route}`, { method: 'POST', headers: { authorization: 'Bearer ' + bridge.token, 'x-fc-session': sid }, body }).then((r) => r.text()); let n = 0
    const goes = async (question, ...steps) => { const sid = 'k' + ++n, from = sent.length; await post('/event/start', sid); await post('/v1/chat/completions', sid, JSON.stringify({ model: 'local', stream: true, tools, messages: [{ role: 'system', content: 'You help.' }, { role: 'user', content: question }, ...steps], fc_session: { turn: 1, step: steps.length ? 2 : 1, question, access: 'ask' } })); const b = sent[from]; assert.equal(b.chat_template_kwargs.enable_thinking, b.reasoning_budget_tokens > 0); return b }
    // A window for a permission that is answered is no end of the request. The side that asks says so behind each answer, also behind a no.
    { const heard = []; bridge.onEvent = (kind, sid) => heard.push([kind, sid]); bridge.onAnswered = (sid) => heard.push(['window', sid]); await post('/event/start', 'w1'); await post('/event/approval', 'w1'); await post('/event/answered', 'w1'); assert.ok(bridge.turns.has('w1')); await post('/event/complete', 'w1'); assert.ok(!bridge.turns.has('w1')); bridge.onEvent = bridge.onAnswered = undefined
      assert.deepEqual(heard, [['start', 'w1'], ['approval', 'w1'], ['window', 'w1'], ['complete', 'w1']])
      assert.match(fs.readFileSync(path.join(__dirname, '../runtime/harness/node_modules/@deepseek-ai/dsh-user-approval/lib/index.js'), 'utf8'), /await this\.decide\(req, session\);\s*finalCommandEvent\("answered",session\.id\);/); assert.match(fs.readFileSync(path.join(__dirname, '../app/host.cjs'), 'utf8'), /bridge\.onAnswered = \(sid\) => voice\?\.answered\(sid\)/) }
    const thinks = async (...a) => (await goes(...a)).chat_template_kwargs.enable_thinking
    assert.equal(await thinks('Explain how a mortgage works.'), false, 'known, and asked aloud'); assert.ok(asked > 0)
    aloud = false; assert.equal(await thinks('Explain how a mortgage works.'), true, 'typed: as before'); aloud = true
    assert.equal(await thinks('Explain how a mortgage works.', { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read', arguments: '{"file_path":"a.txt"}' } }] }, { role: 'tool', tool_call_id: 'c1', content: 'Rates went up.' }, { role: 'user', content: '<system-reminder>\nTime sampled while preparing turn 1, step 2: now\n</system-reminder>' }), true, 'after a look at something, also when the time is told again behind it')
    letter = 'L'; assert.equal(await thinks('Is the printer connected to it?'), true, 'something to look at'); letter = '?'; assert.equal(await thinks('Explain how a mortgage works.'), true, 'a doubt')
    letter = 'W'; assert.equal(await thinks('When did the Titanic sink?'), true, 'the model is not sure of it'); sure = -0.05; assert.equal(await thinks('When did the Titanic sink?'), false, 'a fact that it is sure of')
    letter = 'K'; assert.equal(await thinks('Make a presentation about volcanoes.'), true, 'sorted as knowledge, but something has to be made'); assert.equal(await thinks('What is 17 times 23? Then save it in a file.'), true, 'a second wish')
    assert.equal(await thinks('What is 17 times 23?'), false, 'the app has worked it out'); assert.equal(await thinks('I have three boxes. All labels are wrong. One holds apples, one holds pears, one holds both. From which box do I draw one fruit to name all three?'), true, 'a riddle needs its thought')
    // Behind such an answer the model may not begin a call, and the app asks for none either. Everywhere else the way to the tools stays open.
    const free = async (...a) => { demands = 0; return (await goes(...a)).logit_bias === undefined }
    assert.equal(await free('Explain how a mortgage works.'), false); assert.deepEqual(sent.at(-1).logit_bias, [[7, false]]); assert.equal(sent.at(-1).tool_choice ?? 'auto', 'auto')
    assert.equal(await free('Make a presentation about volcanoes.'), true); letter = 'L'; assert.equal(await free('Is the printer connected to it?'), true); letter = 'K'
    reply = 'By its key.\n\n```python\nimport hashlib\nprint(hashlib.sha256(open("letter.txt", "rb").read()).hexdigest())\n```'
    assert.equal(await free('How do people verify a signature?'), false); assert.equal(demands, 0, 'the app wants nothing to be run')
    aloud = false; assert.equal(await free('How do people verify a signature?'), true, 'typed: as before'); assert.ok(demands > 0); aloud = true
    // The steps in an emergency: the app looks them up by itself, and from the page that it has opened the answer comes at once. A page about something else keeps the thought and the tools.
    const code = reply; reply = 'Call for help.'; letter = 'A'
    const steps = async (page) => {
      const sid = 'k' + ++n, question = 'What do I do when somebody chokes?', web = [...tools, { type: 'function', function: { name: 'research_web', description: 'w', parameters: { type: 'object', properties: { action: { type: 'string' } } } } }]
      const ask = (step, ...more) => post('/v1/chat/completions', sid, JSON.stringify({ model: 'local', stream: true, tools: web, messages: [{ role: 'system', content: 'You help.' }, { role: 'user', content: question }, ...more], fc_session: { turn: 1, step, question, access: 'ask' } }))
      const got = []; bridge.follow = () => (aloud ? (x) => got.push(x) : undefined)
      await post('/event/start', sid); let from = sent.length; const first = await ask(1); assert.equal(sent.length, from, 'the app asks for this look itself'); assert.match(first, /web_search/)
      from = sent.length; await ask(2, { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'research_web', arguments: JSON.stringify({ action: 'web_search', query: question }) } }] }, { role: 'tool', tool_call_id: 'c1', content: JSON.stringify({ query: question, count: 1, results: [{ title: 'T', url: 'https://www.cdc.gov/a' }], opened_page: { title: 'T', url: 'https://www.cdc.gov/a', text: page } }) })
      assert.deepEqual(got.filter((x) => 'alarm' in x), aloud ? [{ alarm: true }] : [], 'whom to call is said once'); bridge.follow = undefined
      return [sent[from].chat_template_kwargs.enable_thinking, sent[from].logit_bias]
    }
    assert.deepEqual(await steps('Somebody chokes: give five back blows.'), [false, [[7, false]]]); assert.deepEqual(await steps('Burns: cool them with water.'), [true, undefined])
    aloud = false; assert.deepEqual(await steps('Somebody chokes: give five back blows.'), [true, undefined], 'typed: as before'); aloud = true; letter = 'K'; reply = code
    // A question of the model waits in the window. Whoever talks with the app hears it as the end of the reply, and the next words are the answer to it.
    { const { inWords } = require('../app/asked-enough.cjs'), o = (...l) => l.map((label) => ({ label })), call = (name, args, index = 0) => ({ index, id: 'c' + index, type: 'function', function: { name, arguments: JSON.stringify(args) } }), ask = (...questions) => call('ask_user_question', { questions: questions.map((q, i) => ({ id: 'q' + i, ...q })) })
      const which = { question: 'Which format would you like?', options: o('PDF', 'Word (Recommended)', 'Excel') }, long = { question: 'What should it cover?', options: o('Everything from the first quarter to the last one', 'Only the summer and what came right after it') }, shelf = [...tools, { type: 'function', function: { name: 'ask_user_question', description: 'a', parameters: { type: 'object', required: ['questions'], properties: { questions: { type: 'array', items: { type: 'object' } } } } } }, { type: 'function', function: { name: 'memory_save', description: 'a', parameters: { type: 'object', required: ['content'], properties: { content: { type: 'string' } } } } }]
      for (const [q, before, want] of [[[{ question: 'Which file do you mean?' }], '', 'Which file do you mean?'], [[which], '', 'Which format would you like: PDF, Word or Excel?'], [[{ question: 'Red or blue?', options: o('Red', 'Blue') }], 'It is ready.', '\n\nRed or blue?'], [[{ question: 'What is the title?' }, { question: 'Who reads it?' }], '', 'What is the title? Who reads it?']]) assert.equal(inWords([ask(...q)], before, {}), want)
      assert.match(inWords([ask(long)], 'Here it is.', {}), /^\n\nWhat should it cover\?\n\n- Every[^]*\n- Only the summer/); assert.match(inWords([ask(long)], '', {}), /^What should it cover\?\n\n- Every/)
      // Seen on a real PC: "What would you like it called? What would you like to name the notes document?" A question is asked once, and only new choices come behind it.
      const named = 'I shall rename the file, sir. What would you like it called?'; assert.equal(inWords([ask({ question: 'What would you like to name the notes document?' })], named, {}), ''); assert.equal(inWords([ask(which)], 'Gladly. What format would you like?', {}), '\n\nPDF, Word or Excel?'); assert.equal(inWords([ask(which)], 'PDF, Word or Excel?', {}), ''); assert.match(inWords([ask(long)], 'What shall it cover?', {}), /^\n\n- Every[^]*\n- Only the summer/)
      // What is never shown anyway goes the old way and is turned down there. A step beside the question comes first.
      for (const q of [{ question: 'Shall I delete them?', options: o('Yes, delete them', 'No, keep them') }, { question: 'What would you like to do next?' }]) assert.equal(inWords([ask(q)], '', { ask: 'Sort my photos' }), undefined)
      assert.equal(inWords([call('read', { file_path: 'a.txt' })], '', {}), undefined); assert.deepEqual(inWords([call('read', { file_path: 'a.txt' }), { ...ask(which), index: 1 }], '', {}), [call('read', { file_path: 'a.txt' })])
      const turn = async (question, before, parts) => { const sid = 'k' + ++n; reply = parts; letter = before.length ? 'L' : 'K'; await post('/event/start', sid); const out = await post('/v1/chat/completions', sid, JSON.stringify({ model: 'local', stream: true, tools: shelf, messages: [{ role: 'system', content: 'You help.' }, { role: 'user', content: question }, ...before], fc_session: { turn: 1, step: before.length ? 2 : 1, question, access: 'ask' } })), list = out.split('\n').filter((l) => l.startsWith('data: {')).map((l) => JSON.parse(l.slice(6)).choices?.[0]).filter(Boolean); return [list.map((c) => c.delta?.content || '').join(''), list.some((c) => c.delta?.tool_calls), list.map((c) => c.finish_reason).filter(Boolean).join()] }
      const whole = (...parts) => turn('What does notes.txt say?', [{ role: 'assistant', content: '', tool_calls: [{ ...call('read', { file_path: 'notes.txt' }), id: 'h1' }] }, { role: 'tool', tool_call_id: 'h1', content: '1: Dentist on Thursday.' }], parts)
      assert.deepEqual(await whole(ask(which)), ['Which format would you like: PDF, Word or Excel?', false, 'stop']); assert.deepEqual(await whole('One note, about the dentist.', ask(which)), ['One note, about the dentist.\n\nWhich format would you like: PDF, Word or Excel?', false, 'stop'])
      assert.deepEqual(await whole(named, ask({ question: 'What would you like to name the notes document?' })), [named, false, 'stop'])
      // An answer that the model knew by itself is no note, and one that the person wants kept is.
      const bones = ['An adult human has 206 bones, sir.', call('memory_save', { content: 'An adult human has 206 bones.' })]; assert.deepEqual(await turn('How many bones does an adult human have?', [], bones), [bones[0], false, 'stop']); assert.equal((await turn('Remember that an adult human has 206 bones.', [], bones))[1], true)
      aloud = false; assert.deepEqual(await whole(ask(which)), ['', true, 'tool_calls'], 'typed: the window asks, as before'); aloud = true; letter = 'K'; reply = code }
    // A file that the app has renamed by itself: that is told at once and without the model, but only when the folder shows it, and only when nothing was added.
    { const was = path.join(work, 'budget.csv'), is = path.join(work, 'costs.csv'), question = 'Rename budget.csv to costs.csv.', shelf = [...tools, { type: 'function', function: { name: 'pwsh', description: 'p', parameters: { type: 'object', properties: { command: { type: 'string' } } } } }], note = (content) => ({ role: 'user', content })
      const goes = async (works, ...more) => {
        const sid = 'k' + ++n, ask = (step, ...m) => post('/v1/chat/completions', sid, JSON.stringify({ model: 'local', stream: true, tools: shelf, messages: [{ role: 'system', content: 'You help.' }, { role: 'user', content: question }, ...m], fc_session: { turn: 1, step, question, access: 'ask', cwd: work } })), told = (out) => out.split('\n').filter((l) => l.startsWith('data: {')).map((l) => JSON.parse(l.slice(6)).choices?.[0]?.delta?.content || '').join('')
        fs.rmSync(is, { force: true }); fs.writeFileSync(was, 'month,rent\n'); await post('/event/start', sid); let from = sent.length; const first = await ask(1); assert.equal(sent.length, from); assert.match(first, /Rename-Item -LiteralPath 'budget\.csv' -NewName 'costs\.csv'/)
        if (works) fs.renameSync(was, is)
        const step = [{ role: 'assistant', content: '', tool_calls: [{ id: 'p1', type: 'function', function: { name: 'pwsh', arguments: '{"command":"Rename-Item"}' } }] }, { role: 'tool', tool_call_id: 'p1', content: '(no output)' }, ...more]
        from = sent.length; const out = told(await ask(2, ...step)); if (sent.length > from) return out; const again = sent.length; await ask(3, ...step); assert.ok(sent.length > again, 'said once, and not behind every later step'); return [out]
      }
      reply = 'The model.'; letter = 'L'; for (const more of [[], [note('<system-reminder>\nTime sampled while preparing turn 1, step 2: now\n</system-reminder>')]]) assert.deepEqual(await goes(true, ...more), ['budget.csv is now called costs.csv.'])
      assert.equal(await goes(false), 'The model.'); assert.equal(await goes(true, note('<added-by-person>\nAnd add a total.\n</added-by-person>')), 'The model.'); reply = code; letter = 'K' }
    // The same for a copy, and for a file that is named without its ending. Where the name is taken, the app asks, and nothing happens beside its question.
    { const desk = path.join(dir, 'desk'), at = (f) => path.join(desk, f), fn = (name, ...keys) => ({ type: 'function', function: { name, description: name, parameters: { type: 'object', properties: Object.fromEntries(keys.map((k) => [k, { type: 'string' }])) } } }), shelf = [...tools, fn('pwsh', 'command'), fn('edit', 'file_path', 'old_string', 'new_string')]
      const files = { 'budget.csv': 'month,rent\nMay,1200\n', 'costs.csv': 'old\n', 'notes.txt': 'Dentist on Thursday.\n' }, fresh = () => { fs.rmSync(desk, { recursive: true, force: true }); fs.mkdirSync(desk); for (const f in files) fs.writeFileSync(at(f), files[f]) }
      const user = (content) => ({ role: 'user', content }), done = (content, c) => [{ role: 'assistant', content: '', tool_calls: [{ id: 'q1', type: 'function', function: { name: 'pwsh', arguments: JSON.stringify(c) } }] }, { role: 'tool', tool_call_id: 'q1', content }]
      const step = async (sid, number, before, question, ...more) => {
        const from = sent.length, out = await post('/v1/chat/completions', sid, JSON.stringify({ model: 'local', stream: true, tools: shelf, messages: [{ role: 'system', content: 'You help.' }, ...before, user(question), ...more], fc_session: { turn: before.length ? 2 : 1, step: number, question, access: 'ask', cwd: desk } })), list = out.split('\n').filter((l) => l.startsWith('data: {')).map((l) => JSON.parse(l.slice(6)).choices?.[0]).filter(Boolean)
        const calls = list.flatMap((c) => c.delta?.tool_calls || []); return { said: list.map((c) => c.delta?.content || '').join(''), name: calls[0]?.function?.name, args: calls.length ? JSON.parse(calls.map((c) => c.function?.arguments || '').join('') || '{}') : undefined, end: list.map((c) => c.finish_reason).filter(Boolean).join(), model: sent.slice(from) }
      }
      const begin = async (question, before = []) => { const sid = 'k' + ++n; await post('/event/start', sid); return { sid, ...(await step(sid, 1, before, question)) } }
      reply = 'The model.'; letter = 'L'
      for (const loud of [true, false]) {
        aloud = loud; fresh(); const copy = 'Make a copy of my budget and call it plan.', a = await begin(copy); assert.deepEqual([a.model.length, a.name, a.args.command], [0, 'pwsh', "Copy-Item -LiteralPath 'budget.csv' 'plan.csv'"])
        fs.copyFileSync(at('budget.csv'), at('plan.csv')); const b = await step(a.sid, 2, [], copy, ...done('(no output)', a.args)); assert.deepEqual([b.model.length, b.said, b.end], [0, 'I made a copy of budget.csv. It is called plan.csv.', 'stop'])
        // The name is taken: one question, no step, and the model is not asked at all. The answer to it is one step again.
        const wish = 'Rename my budget to costs.', c = await begin(wish), question = 'There is a file called costs.csv already. Shall I replace it, or would you like another name?'; assert.deepEqual([c.model.length, c.said, c.name, c.end], [0, question, undefined, 'stop']); assert.equal(fs.readFileSync(at('costs.csv'), 'utf8'), 'old\n')
        const past = [user(wish), { role: 'assistant', content: question }], yes = await begin('Yes, replace it.', past); assert.deepEqual([yes.model.length, yes.name, yes.args.command], [0, 'pwsh', "Move-Item -LiteralPath 'budget.csv' 'costs.csv' -Force"])
        fs.renameSync(at('budget.csv'), at('costs.csv')); assert.equal((await step(yes.sid, 2, past, 'Yes, replace it.', ...done('(no output)', yes.args))).said, 'budget.csv is now called costs.csv.'); fresh()
        assert.equal((await begin('Call it costs 2.', past)).args.command, "Rename-Item -LiteralPath 'budget.csv' -NewName 'costs 2.csv'"); const no = await begin('Leave it.', past); assert.deepEqual([no.model.length, no.name, no.said, no.end], [0, undefined, 'All right. Both files stay as they are.', 'stop'])
        // For a change the app opens the file, and the model is told that this file is meant and none of the saved memories.
        const change = 'Add milk to my notes.', d = await begin(change); assert.deepEqual([d.model.length, d.name, path.basename(d.args.file_path)], [0, 'read', 'notes.txt'])
        const e2 = await step(d.sid, 2, [], change, { role: 'assistant', content: '', tool_calls: [{ id: 'r1', type: 'function', function: { name: 'read', arguments: JSON.stringify(d.args) } }] }, { role: 'tool', tool_call_id: 'r1', content: '1: Dentist on Thursday.' }); assert.ok(e2.model.length > 0); assert.match(e2.model[0].messages.map(text).join('\n'), /notes\.txt in this project is meant, which is a file and none of the saved memories/)
        // The model names the text of a line and not its end. An empty line would stay there, so the app takes its line break along.
        { const off = 'Take the milk off my notes.'; fs.writeFileSync(at('notes.txt'), 'Dentist on Thursday.\nMilk\nBread\n'); const f = await begin(off); reply = { index: 0, id: 'e8', type: 'function', function: { name: 'edit', arguments: '{"file_path":"notes.txt","old_string":"Milk","new_string":""}' } }
          const g = await step(f.sid, 2, [], off, { role: 'assistant', content: '', tool_calls: [{ id: 'r8', type: 'function', function: { name: 'read', arguments: JSON.stringify(f.args) } }] }, { role: 'tool', tool_call_id: 'r8', content: '1: Dentist on Thursday.\n2: Milk\n3: Bread' }); assert.deepEqual([g.name, g.args.old_string, g.args.new_string], ['edit', 'Milk\n', '']); reply = 'The model.'; fresh() }
        // "And bread too.": the app opens the file of the last request, and the tools hear of that request as well.
        { const past = [user(change), { role: 'assistant', content: '', tool_calls: [{ id: 'r7', type: 'function', function: { name: 'edit', arguments: '{"file_path":"notes.txt","old_string":"Thursday.","new_string":"Thursday.\\nMilk"}' } }] }, { role: 'tool', tool_call_id: 'r7', content: 'The file notes.txt has been updated.' }, { role: 'assistant', content: 'Milk has been added.' }], more = await begin('And bread too.', past)
          assert.deepEqual([more.model.length, more.name, path.basename(more.args.file_path), require('../app/wish.cjs').load(more.sid, home).on], [0, 'read', 'notes.txt', { file: 'notes.txt', wish: change }]); assert.deepEqual(require('../app/wish.cjs').load(d.sid, home).on, { file: 'notes.txt', adds: ['milk'] }) }
        // Whoever listens hears that it was done when it was done: the voice is told before each step how the one before it went.
        for (const [result, want] of [['The file notes.txt has been updated.', true], ['Error: the user rejected tool "edit"', false], ['the user rejected tool "edit"', false], ['Error: old_string was not found in the file.', false]]) {
          const got = [], opened = [{ role: 'assistant', content: '', tool_calls: [{ id: 'r1', type: 'function', function: { name: 'read', arguments: JSON.stringify(d.args) } }] }, { role: 'tool', tool_call_id: 'r1', content: '1: Dentist on Thursday.' }], call = { index: 0, id: 'e2', type: 'function', function: { name: 'edit', arguments: JSON.stringify({ file_path: 'notes.txt', old_string: 'Thursday.', new_string: 'Thursday.\nMilk' }) } }, claim = 'Milk has been added to your notes.'
          bridge.follow = () => (aloud ? (x) => got.push(x) : undefined); const f = await begin(change), first = got.splice(0); reply = [claim, call]; const g = await step(f.sid, 2, [], change, ...opened), second = got.splice(0); reply = 'The model.'; assert.equal(g.name, 'edit')
          await step(f.sid, 3, [], change, ...opened, { role: 'assistant', content: claim, tool_calls: [{ id: 'e2', type: 'function', function: call.function }] }, { role: 'tool', tool_call_id: 'e2', content: result }); bridge.follow = undefined
          const dids = (l) => l.filter((x) => 'did' in x).map((x) => x.did); assert.deepEqual([first, second, got].map(dids), loud ? [[], [false], [want]] : [[], [], []], result)
          if (loud) assert.ok(second.findIndex((x) => 'did' in x) < second.findIndex((x) => x.text), 'and before its first word')
        }
        // "I have added it" goes on to whoever listens, who waits for the step behind it. Seen on a real PC: "I have not changed anything myself" was heard, and the file was changed.
        { const got = [], early = "I've added milk to your notes.", opened = [{ role: 'assistant', content: '', tool_calls: [{ id: 'r2', type: 'function', function: { name: 'read', arguments: JSON.stringify(d.args) } }] }, { role: 'tool', tool_call_id: 'r2', content: '1: Dentist on Thursday.' }]; bridge.follow = () => (aloud ? (x) => got.push(x) : undefined)
          const f = await begin(change); got.length = 0; reply = [early, { index: 0, id: 'e5', type: 'function', function: { name: 'edit', arguments: JSON.stringify({ file_path: 'notes.txt', old_string: 'Thursday.', new_string: 'Thursday.\nMilk' }) } }]; const g = await step(f.sid, 2, [], change, ...opened); reply = 'The model.'; bridge.follow = undefined
          assert.deepEqual([g.said, g.name], [early, 'edit']); assert.equal(got.map((x) => x.text || '').join(''), loud ? early : '') }
        // Seen on a real PC: "The heater note has been removed from your notes", and the model had only read them. The app looks at the file, asks for the change once more, and
        // says so when nothing comes of it.
        { const json = e.json, claim = 'Milk has been added to your notes.', opened = [{ role: 'assistant', content: '', tool_calls: [{ id: 'r4', type: 'function', function: { name: 'read', arguments: JSON.stringify(d.args) } }] }, { role: 'tool', tool_call_id: 'r4', content: '1: Dentist on Thursday.' }], call = { id: 'e6', type: 'function', function: { name: 'edit', arguments: JSON.stringify({ file_path: 'notes.txt', old_string: 'Thursday.', new_string: 'Thursday.\nMilk' }) } }
          for (const [does, want] of [[true, [claim, 'edit', 'tool_calls']], [false, ['I have not changed anything in notes.txt.', undefined, 'stop']]]) {
            fresh(); const got = [], more = []; bridge.follow = () => (aloud ? (x) => got.push(x) : undefined); e.json = async (u, b) => (/completions$/.test(u) && /the request is not done yet/.test(text(b.messages.at(-1))) ? (more.push(b), { choices: [{ finish_reason: does ? 'tool_calls' : 'stop', message: does ? { content: '', tool_calls: [call] } : { content: 'All done.' } }] }) : json(u, b))
            const f = await begin(change); got.length = 0; reply = claim; const g = await step(f.sid, 2, [], change, ...opened); assert.deepEqual([g.said.trim(), g.name, g.end], want); assert.equal(more.length, 1); assert.equal(got.map((x) => x.text || '').join('').trim(), loud ? want[0] : ''); if (!does) continue
            // Behind the step it is true, and nobody is asked again.
            fs.writeFileSync(at('notes.txt'), 'Dentist on Thursday.\nMilk\n'); got.length = 0; const h = await step(f.sid, 3, [], change, ...opened, { role: 'assistant', content: claim, tool_calls: [call] }, { role: 'tool', tool_call_id: 'e6', content: 'The file notes.txt has been updated.' }); assert.deepEqual([h.said, h.name, h.end, more.length], [claim, undefined, 'stop', 1]); if (loud) assert.equal(got.find((x) => 'did' in x).did, true)
          }
          // What the answer says about something else stays, and on the screen stands that nothing was changed.
          e.json = json; reply = 'Your notes hold one line, about the dentist.'; fresh(); const f = await begin(change), g = await step(f.sid, 2, [], change, ...opened); assert.equal(g.said, reply + '\n\n> **Left unchanged:** nothing in notes.txt was changed.'); e.json = json; bridge.follow = undefined; reply = 'The model.'; fresh() }
        // What the app writes under an answer reaches whoever listens, as it stands on the screen.
        { const got = [], tidy = 'Clean up my notes.', failed = [{ role: 'assistant', content: '', tool_calls: [{ id: 'p7', type: 'function', function: { name: 'pwsh', arguments: '{"command":"python tidy.py"}' } }] }, { role: 'tool', tool_call_id: 'p7', content: 'PermissionError: [Errno 13] Permission denied\n[exit code: 1]' }]; bridge.follow = () => (aloud ? (x) => got.push(x) : undefined)
          const f = await begin(tidy); got.length = 0; reply = 'Your notes are tidy now.'; const g = await step(f.sid, 2, [], tidy, ...failed); reply = 'The model.'; bridge.follow = undefined
          assert.match(g.said, /^Your notes are tidy now\.\n\n> \*\*Not confirmed:\*\* the last command stopped with an error/); assert.equal(got.map((x) => x.text || '').join(''), loud ? g.said : ''); assert.equal(S.remarks(g.said, '').but, 'But the last command stopped with an error, so part of this may not be done.') }
        // A summary of the chat, a request that belongs to no chat and an answer in one piece have the same steps behind them. Nobody listens to those, and they reach the model.
        for (const [what, headers, stream] of [['a summary', { 'x-fc-purpose': 'compaction' }, true], ['another purpose', { 'x-fc-purpose': 'title' }, true], ['no chat', { 'x-fc-session': '' }, true], ['one piece', {}, false]]) {
          const got = [], sid = 'k' + ++n, steps = [user(change), { role: 'assistant', content: '', tool_calls: [{ id: 'e3', type: 'function', function: { name: 'edit', arguments: '{"file_path":"notes.txt","old_string":"a","new_string":"b"}' } }] }, { role: 'tool', tool_call_id: 'e3', content: 'The file notes.txt has been updated.' }]; bridge.follow = () => (aloud ? (x) => got.push(x) : undefined); await post('/event/start', sid)
          const from = sent.length, answer = await fetch(`http://127.0.0.1:${bridge.port}/v1/chat/completions`, { method: 'POST', headers: { authorization: 'Bearer ' + bridge.token, 'x-fc-session': sid, ...headers }, body: JSON.stringify({ model: 'local', stream, messages: [{ role: 'system', content: 'You help.' }, ...steps, user('Go on.')] }) }), out = await answer.text(); bridge.follow = undefined
          assert.ok(answer.ok && sent.length > from && [...out.matchAll(/"content":"([^"]*)"/g)].map((m) => m[1]).join('') === 'The model.', `${what}: ${out.slice(0, 200)}`); assert.deepEqual(got, [], what)
        }
        // And whatever goes wrong in that look at the steps costs nobody the answer.
        { const enough = require('../app/asked-enough.cjs'), { did } = enough, f = await begin(change), edited = [{ role: 'assistant', content: '', tool_calls: [{ id: 'e4', type: 'function', function: { name: 'edit', arguments: '{}' } }] }, { role: 'tool', tool_call_id: 'e4', content: 'The file notes.txt has been updated.' }]
          bridge.follow = () => () => {}; enough.did = () => assert.fail('broken on purpose'); assert.equal((await step(f.sid, 2, [], change, ...edited)).said, 'The model.'); enough.did = did; bridge.follow = undefined }
        // Two things in one request: the app makes the copy, says so once the folder shows it, and opens it for the change in the same step. The model takes only the change.
        for (const works of [true, false]) {
          fresh(); const two = 'Make a copy of my budget, call it plan and set the rent in May to 1300 in it.', got = []; bridge.follow = () => (aloud ? (x) => got.push(x) : undefined)
          const f = await begin(two); assert.deepEqual([f.model.length, f.said, f.name, f.args.command], [0, '', 'pwsh', "Copy-Item -LiteralPath 'budget.csv' 'plan.csv'"]); got.length = 0
          if (works) fs.copyFileSync(at('budget.csv'), at('plan.csv')); const past = done(works ? '(no output)' : 'Error: access denied', f.args), g = await step(f.sid, 2, [], two, ...past), given = got.splice(0)
          if (!works) { assert.ok(g.model.length > 0); assert.equal(g.said, 'The model.'); assert.match(g.model.at(-1).messages.map(text).join('\n'), /Do it with pwsh: Copy-Item -LiteralPath 'budget\.csv' 'plan\.csv'\. Then do the rest of the request/); assert.ok(!given.some((x) => x.sure)); continue }
          const made = 'I made a copy of budget.csv, and it is called plan.csv.'; assert.deepEqual([g.model.length, g.said, g.name, path.basename(g.args.file_path), g.end], [0, made, 'read', 'plan.csv', 'tool_calls'])
          assert.deepEqual(given, loud ? [{ did: true }, { look: true }, { sure: true }, { text: made }, { tool: 'read' }, { end: true }] : [])
          const h = await step(f.sid, 3, [], two, ...past, { role: 'assistant', content: made, tool_calls: [{ id: 'r3', type: 'function', function: { name: 'read', arguments: JSON.stringify(g.args) } }] }, { role: 'tool', tool_call_id: 'r3', content: '1: month,rent\n2: May,1200' })
          assert.ok(h.model.length > 0); assert.equal(h.said, 'The model.\n\n> **Left unchanged:** nothing in plan.csv was changed.'); assert.match(h.model.at(-1).messages.map(text).join('\n'), /The first part of the request is done already: plan\.csv is there now, a copy of budget\.csv\. The rest of it wants something in plan\.csv changed/); assert.ok(!got.some((x) => x.sure))
        }
        bridge.follow = undefined; fresh()
        // Seen on a real PC: the model asked whether it may replace the file, and replaced it in the same step.
        const edit = { index: 0, id: 'e1', type: 'function', function: { name: 'edit', arguments: JSON.stringify({ file_path: 'costs.csv', old_string: 'old', new_string: 'new' }) } }, look = [{ role: 'assistant', content: '', tool_calls: [{ id: 'r2', type: 'function', function: { name: 'read', arguments: '{"file_path":"costs.csv"}' } }] }, { role: 'tool', tool_call_id: 'r2', content: '1: old' }], tidy = 'Tidy up costs.csv.'
        for (const [said, held] of [['Shall I replace what is in costs.csv, or keep both files?', true], ['I replace the old line now.', false]]) { reply = [said, edit]; const f = await begin(tidy), g = await step(f.sid, 2, [], tidy, ...look); assert.deepEqual([g.said, g.name, g.end], held ? [said, undefined, 'stop'] : [said, 'edit', 'tool_calls'], said); reply = 'The model.' }
      }
      aloud = true; reply = code; letter = 'K' }
    // A model that begins a call with several signs, as others do: there it stays as it was.
    sign = [1, 2]; e.state.model = 'another'; assert.equal(await free('How do people verify a signature?'), true); assert.ok(demands > 0)
    await bridge.close?.(); server.close() }
  pass('less silence: sorted in the pause, no thought before what is known, and no tool behind it')

  // ---- the natural voice fits the engine that the app ships
  const parts = JSON.parse(read('setup', 'parts.json')), text = JSON.stringify(parts), program = fs.readFileSync(at('alfred-voice.exe'))
  assert.match(text, /llama-b13559-bin-win-cuda/, 'the engine changed: build docs/voice again for it, and put the new checksum of ggml-base.dll into card.cjs')
  assert.equal(program.toString('latin1', 0, 2), 'MZ'); assert.equal(fs.statSync(at('alfred.spk')).size, 4096)
  for (const f of ['LICENSE-qwentts.txt', 'build.sh', 'alfred-voice.cpp']) assert.ok(fs.existsSync(path.join(root, 'docs', 'voice', f)), f)
  pass('the program of the natural voice belongs to this version of the engine')
  const setup = require('../app/setup.cjs')
  for (const [s, op] of [['turn on voice', 'connect'], ['turn on voice control', 'connect'], ['turn off voice', 'disconnect'], ['is voice on', 'status']]) { const w = setup.wants(s); assert.equal(w?.op, op, s); assert.equal(w.id, 'voice', s) }
  for (const s of ['transcribe this voice recording', 'write a song about her voice', 'add a voice actor to the credits']) assert.notEqual(setup.wants(s)?.id, 'voice', s)
  pass('"turn on voice" in the chat opens its page')

  // ---- the real ear
  const real = new Parts(path.join(root, 'models', 'voice')), sherpa = path.join(root, 'runtime', 'harness', 'node_modules', 'sherpa-onnx-node'), samples = path.join(root, 'models', 'voice', 'hear', 'test_wavs')
  if (real.all(false) && fs.existsSync(samples)) {
    const events = [], r = new Voice({ root, dir: path.join(root, 'models', 'voice'), temp: dir, node: process.execPath, python: require('../app/platform-env.cjs').pythonBin(root), engine: sherpa, options: { ...start, voice: true, voiceKind: 'Hugh', voiceWake: false }, tell: (s) => events.push(s), page: async () => ({ send() {}, close() {} }), put: async (t) => (events.sent = t, { sid: 'x' }) })
    r.light = () => ({ load: async () => {} })
    await r.sync(); await r.talk()
    const wav = fs.readFileSync(path.join(samples, fs.readdirSync(samples).find((f) => /\.wav$/.test(f)))), sound = Buffer.concat([wav.subarray(44), Buffer.alloc(16000 * 2 * 3)])
    for (let i = 0; i < sound.length; i += 3200) r.fromPage('sound', sound.subarray(i, i + 3200))
    await until(() => events.sent, 60000); assert.ok(events.sent.split(' ').length > 3, events.sent)
    const { ear, pen } = r; r.close(); await until(() => ear.killed && pen.child.killed)
    pass('a real recording is written down: ' + events.sent.slice(0, 60))
  } else console.log('SKIP the real ear, because models/voice is not filled')
  fs.rmSync(dir, { recursive: true, force: true })
  console.log('Voice checks passed.')
  process.exit(0)
})().catch((e) => { console.error(e); process.exit(1) })
