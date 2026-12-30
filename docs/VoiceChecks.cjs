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
  assert.ok(S.pieces('word, '.repeat(200) + 'end.').every((p) => p.length <= 241)); assert.equal(S.pieces('word, '.repeat(200) + 'end.').join(' ').replace(/ /g, ''), ('word, '.repeat(200) + 'end.').replace(/ /g, ''))
  pass('code, tables, links and marks are never read out')
  const q = 'how is my PC', a = 'Drive C: has 9 GB free of 1,476 GB. CPU 12%, 48 °C. It cost $450. Anna wrote it on December 30. 2.37 million rows, twenty-five files, at 14:05.'
  const good = ['You have 9 GB free.', 'It has 1476 GB.', 'The CPU is at 12 percent and 48 degrees.', "I'd say 450 dollars is fine.", 'Anna did it on December 30.', 'About 2.4 million rows.', 'There are 25 files.', 'At 14:05, three things happened.', "Well, Alfred isn't sure."]
  for (const s of good) assert.equal(S.checked(s, q, a, 'Alfred').lost, 0, s)
  for (const s of ['You have 10 GB free.', 'The CPU is at 12 degrees.', 'It cost 45 dollars.', 'I asked Peter about it.', 'There are forty files.', 'It was at 14:06.', 'That is 9 percent.']) assert.equal(S.checked(s, q, a, 'Alfred').lost, 1, s)
  pass('a number, unit or name that is not in the answer is never said')
  for (const [t, want] of [['Highs of 31\u00b0F, 12% rain.', 'Highs of 31 degrees, 12 percent rain.'], ['It cost $450, or $1.2 million.', 'It cost 450 dollars, or 1.2 million dollars.'], ['Drive C: has 1 GB of 476 GB.', 'Drive C has 1 gigabyte of 476 gigabytes.'], ['Look at cart.py and/or example.com.', 'Look at cart dot py or example dot com.'], ['He left.then 5-10% at 14:05, version 3.5', 'He left.then 5 to 10 percent at 14:05, version 3.5'], ['Salt & pepper', 'Salt and pepper'], ['I made C:\\Users\\Jo Doe\\Desktop\\notes.txt and /home/jo/a/Notes for you.', 'I made notes dot txt and Notes for you.'], ['It is in C:\\Temp now, 1/2 done.', 'It is in Temp now, 1/2 done.']]) assert.equal(S.aloud(t), want)
  pass('signs are written out before the voice reads them')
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
  for (const style of Object.keys(M.LINES)) for (const kind of Object.keys(M.LINES.butler)) for (let k = 0; k < 8; k++) { const t = M.line(kind, { style, call: 'sir', n: 'Alfred' }); assert.ok(!/[{}]|undefined|,,/.test(t), t); assert.ok(kind === 'wait' && style === 'facts' ? !t : t, style + ' ' + kind) }
  assert.ok(new Set(Array.from({ length: 4 }, () => M.line('opened', { style: 'butler', n: 'Spotify' }))).size > 1, 'he does not say the same words each time')
  assert.match(await S.spoken({ question: 'open spotify', answer: 'Opened Spotify.', name: 'Alfred', style: 'butler', call: 'sir', ask: () => assert.fail('no model is needed for this') }), /Spotify/)
  assert.match(await S.spoken({ question: q, answer: 'The folder is ready.', name: 'Alfred', style: 'butler', call: 'sir', ask: async () => { throw Error('busy') } }), /^The folder is ready, sir\.$/, 'also without the model')
  assert.equal(S.checked('It is ready. That is a little more than a third of it.', 'q', 'It is ready.', 'Alfred').text, 'It is ready.', 'no sum of its own')
  assert.ok(S.system('Alfred', 'butler', 'sir').includes('"sir"') && !S.system('Alfred', 'facts', 'sir').includes('"sir"'))
  const joined = S.pieces('One is here. Two is there. '.repeat(20), 200); assert.ok(joined.length < 5 && joined.every((x) => x.length <= 230), 'sentences are spoken together'); assert.equal(joined.join(' ').split('One').length, 21)
  assert.equal(S.pieces('One is here. Two is there.').length, 2)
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
    talks = true; feed(20); seen.length = 0; keys.push('NEAR'); feed(5); assert.ok(seen.includes('maybe'), 'a new call is looked at') }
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
  v.patience = 30; await ask1(); await v.talk(); await wait(60); assert.ok(!last(v, 'say'), 'nothing is said while somebody talks'); v.close()
  pass('work that takes a while is not silent')
  // ---- a talk that flows
  { const { overhear } = require('../app/overhear.cjs'), res = new (require('node:events'))(), sent = [], heard = []
    res.write = (x) => sent.push(String(x)); res.end = (x) => { if (x) sent.push(String(x)) }
    overhear(res, (x) => heard.push(x)); const line = (d) => 'data: ' + JSON.stringify({ choices: [{ delta: d }] }) + '\n\n', all = line({ reasoning_content: 'hm' }) + line({ content: 'It is ' }) + ': still working\n\n' + line({ content: 'four\u00b0.' }) + line({ tool_calls: [{ index: 0, function: { name: 'run_python', arguments: '' } }] }) + line({ tool_calls: [{ index: 0, function: { arguments: '{}' } }] }) + 'data: [DONE]\n\n', bytes = Buffer.from(all)
    for (let i = 0; i < bytes.length; i += 7) res.write(bytes.subarray(i, i + 7)); res.end(); res.emit('close')
    assert.equal(heard.map((x) => x.text || '').join(''), 'It is four\u00b0.'); assert.deepEqual(heard.filter((x) => !x.text), [{ tool: 'run_python' }, { end: true }]) }
  const { Flow } = require(at('flow.cjs')), slice = (t, n = 3) => { const f = new Flow(), out = []; for (let i = 0; i < t.length; i += n) out.push(...f.push(t.slice(i, i + n))); const early = out.length; out.push(...f.end()); return { out, early, f } }
  { const x = slice('The capital is **Canberra**. Mr. Holm has version 3.5 of it. And more'); assert.deepEqual(x.out, ['The capital is Canberra.', 'Mr. Holm has version 3.5 of it.', 'And more']); assert.equal(x.early, 2, 'a whole sentence does not wait for the next one')
    const y = slice('# Title\nIt is cold.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nlet a = 1. b\n```\n- Bring a coat.\n'); assert.deepEqual(y.out, ['It is cold.', 'Bring a coat.']); assert.ok(y.f.more, 'a table is for the screen')
    const z = slice('One two three four five six seven eight nine ten. '.repeat(20) + 'Shall I go on?'); assert.ok(z.f.words <= 75 && z.f.more && z.f.last === 'Shall I go on?') }
  pass('the sentences of an answer are there as soon as they are written')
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
  pass('"um" and "like" are thinking and not a request')
  { const lines = [], halts = [], puts = [], w = make({ record: (x) => lines.push(x), halt: (sid) => halts.push(sid) }); w.put = async (t, over) => (puts.push([t, over]), { sid: 's1' }); await w.sync(); const said = (k) => w.log.filter((x) => x[0] === 'say').slice(k).map((x) => x[1])
    const say = async (text, why = 'button', part = 1) => { w.text = text; await w.heard({ what: 'open', why }); await w.heard({ what: 'begin', why }); await w.heard({ what: 'pause', sound: Buffer.alloc(32000), part, why }); await w.heard({ what: 'said', sound: Buffer.alloc(32000), part, why }) }
    // Only "um": nothing is sent.
    await w.talk(); await say('Um, like'); assert.equal(puts.length, 0); assert.equal(w.phase, 'idle')
    // The first sentence is told while the rest is still being written.
    await w.talk(); assert.equal(w.level('s1', 'chat', 2), 2, 'a typed request thinks as long as before'); await say('What is the capital of Australia?'); assert.deepEqual(puts, [['What is the capital of Australia?', false]]); w.event('start', 's1')
    assert.equal(w.level('s1', 'chat', 2), 0); assert.equal(w.level('s1', 'work', 3), 1); assert.equal(w.follow('other'), undefined)
    const messages = [{ role: 'user', content: 'typed' }, { role: 'user', content: 'What is the capital of Australia?' }]; w.aloud('s1', messages); assert.equal(messages[0].content, 'typed'); assert.match(messages[1].content, /^What is the capital of Australia\?\n\n<system-reminder>The person said this aloud/)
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
    w.event('start', 's1'); await w.talk(); await say('Look up the weather in Boston.'); w.event('start', 's1'); give = w.follow('s1'); give({ tool: 'web_search' }); w.text = 'And in Chicago too.'; w.breath = 0; await w.heard({ what: 'pause', sound: Buffer.alloc(9), part: 6, why: 'on' }); assert.equal(w.words, 'Look up the weather in Boston. And in Chicago too.'); assert.equal(halts.length, 2); w.stop(); w.event('stop', 's1'); halts.pop()
    // Talking over the voice: "uh-huh" and its own echo change nothing, a real sentence stops it.
    await w.talk(); await say('Tell me a story.'); w.event('start', 's1'); give = w.follow('s1'); give({ text: 'Once there was a small house in the woods. And' }); await until(() => last(w, 'page')[1] === 'play'); w.from('playing', w.turn)
    for (const t of ['Uh-huh.', 'there was a small house in', 'um like']) { w.text = t; await w.heard({ what: 'aside', sound: Buffer.alloc(9), from: 3, live: true }); assert.equal(w.phase, 'speaking', t) }
    w.text = 'no make it about a dog'; await w.heard({ what: 'aside', sound: Buffer.alloc(9), from: 3, live: true }); assert.equal(w.phase, 'listening'); assert.deepEqual(last(w, 'ear')[2], { open: 'again', from: 3, more: true }); assert.equal(halts.length, 2); w.event('stop', 's1'); await say('No, make it about a dog.', 'again'); assert.deepEqual(puts.at(-1), ['Tell me a story. No, make it about a dog.', true], 'into the first words of the answer: one request')
    // Later on, it is a request of its own.
    w.event('start', 's1'); give = w.follow('s1'); give({ text: 'Once there was a dog. And' }); await until(() => last(w, 'page')[1] === 'play'); w.from('playing', w.turn); w.now.heard -= 5000; w.text = 'what was its name'; await w.heard({ what: 'aside', sound: Buffer.alloc(9), from: 3, live: true }); w.event('stop', 's1'); await say('What was its name?', 'again'); assert.deepEqual(puts.at(-1), ['What was its name?', true]); w.stop(); w.event('complete', 's1'); await wait(20); assert.ok(!w.telling && w.phase === 'idle', 'after Stop the answer is not told either')
    // Each request left one line of times, and no sound.
    const told = lines.find((x) => x.text === 'What is the capital of Australia?'); assert.equal(told.end, 'told'); for (const k of ['sent', 'put', 'start', 'word', 'sentence', 'sound']) assert.ok(Number.isInteger(told[k]) && told[k] < 5000, k + ' ' + told[k]); assert.equal(told.pauses.length, 1); assert.ok(lines.some((x) => x.joined === 1)); assert.ok(lines.every((x) => JSON.stringify(x).length < 1500)); w.close() }
  pass('a talk flows: the answer begins with its first sentence, more words join the request, and it goes on without the name')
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
    const events = [], r = new Voice({ root, dir: path.join(root, 'models', 'voice'), temp: dir, node: process.execPath, python: '', engine: sherpa, options: { ...start, voice: true, voiceKind: 'Hugh', voiceWake: false }, tell: (s) => events.push(s), page: async () => ({ send() {}, close() {} }), put: async (t) => (events.sent = t, { sid: 'x' }) })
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
