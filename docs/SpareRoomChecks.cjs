'use strict'
// The app gives back the room that nobody needs, and never touches what belongs to the person.
const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib'), crypto = require('crypto')
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-spare-')))
process.env.FINALCOMMAND_LOGS = path.join(base, 'notes')
const spare = require('../app/spare-room.cjs'), DAY = 864e5, GB = 1e9
let count = 0
const check = (ok, words, more = '') => { require('assert').ok(ok, words + (more === '' ? '' : ': ' + JSON.stringify(more))); count++ }
// A folder of the app with what real use leaves in it.
function folder(name) {
  const root = path.join(base, name), at = (f) => path.join(root, ...f.split('/'))
  return {
    root, at, here: (f) => fs.existsSync(at(f)),
    put: (f, text = 'x') => { fs.mkdirSync(path.dirname(at(f)), { recursive: true }); fs.writeFileSync(at(f), text); return at(f) },
    // `days` from now everything that was put here is that old. Its first day cannot be set back.
    tidy: (days, more = {}) => spare.tidy({ root, now: Date.now() + days * DAY, left: 500 * GB, ...more }),
  }
}
;(async () => {
  // Git protects its files, and one of them stopped the whole cleaning. A link leads to something that is not ours.
  {
    const f = folder('links'), deep = f.put('a/dsh-one/objects/ab/protected', 'x'.repeat(1000)); f.put('a/dsh-one/plain', 'y'.repeat(500)); fs.chmodSync(deep, 0o444)
    f.put('mine/thesis.docx', 'years of work'); fs.symlinkSync(f.at('mine'), f.at('a/dsh-one/way'), 'junction')
    fs.linkSync(f.put('mine/twice', 'z'.repeat(700)), f.at('a/dsh-one/twice'))
    check((await spare.size(f.at('a'))) === 2200, 'A folder is measured without what a link leads to')
    const room = await spare.gone(f.at('a/dsh-one'))
    check(!f.here('a/dsh-one') && f.here('mine/thesis.docx') && f.here('mine/twice'), 'A folder with protected files goes, and what a link leads to stays')
    check(room === 1500, 'A file that has a second name makes no room', room)
    f.put('b/one/protected'); fs.chmodSync(f.at('b/one/protected'), 0o444); fs.symlinkSync(f.at('mine'), f.at('b/way'), 'junction'); spare.remove(f.at('b')); spare.remove(f.at('b'))
    check(!f.here('b') && f.here('mine/thesis.docx'), 'The quick way does the same')
    check((await spare.gone(f.at('nothing'))) === 0 && (await spare.size(f.at('nothing'))) === 0, 'What is not there is no mistake')
  }
  // The chat program keeps its changes in folders of its own. 2,955 of them were left.
  {
    const f = folder('left'), old = new Date(Date.now() - 2 * 36e5)
    for (const n of ['a', 'b', 'c']) { const file = f.put('temp/dsh-workspace-changes-' + n + '/objects/x'); fs.chmodSync(file, 0o444); fs.utimesSync(f.at('temp/dsh-workspace-changes-' + n), old, old) }
    f.put('temp/dsh-new/x'); f.put('temp/wish/one.json'); fs.utimesSync(f.at('temp/wish'), old, old)
    await spare.leftovers([f.at('temp'), f.at('none')])
    check(fs.readdirSync(f.at('temp')).join() === 'dsh-new,wish', 'Folders of an earlier run go, and the one of this run stays', fs.readdirSync(f.at('temp')))
  }
  // A month of use.
  const used = (name) => {
    const f = folder(name)
    for (const x of ['data/memory.db', 'data/device.json', 'data/harness/sessions/one/session-a/session.v4.jsonl', 'data/harness/temp/undo/session-a/1.bak', 'data/harness/temp/wish/session-a.json', 'data/harness/temp/protect/session-a.json', 'workspace/Projects/General/report.docx', 'models/Vector.gguf', 'models/manifest.json', 'models/voice/main/talker.gguf', 'backups/chats-2026-12-01T00-00-00-000Z-abcdef/data.json', 'data/cache/tools/config/rules.yml', 'data/cache/Partitions/browser-me/Cache/c', 'data/cache/Partitions/browser-me/Cookies', 'data/cache/Partitions/old/Cookies', 'data/cache/Partitions/old/IndexedDB/x', 'data/harness/local/SomeProgram/settings.json', 'data/harness/local/ms-playwright/chrome.exe', 'runtime/python/python.exe']) f.put(x)
    f.mine = ['data', 'workspace', 'models', 'backups', 'runtime'].flatMap((d) => fs.readdirSync(f.at(d), { recursive: true }).map((n) => d + '/' + n.replaceAll('\\', '/'))).filter((n) => fs.statSync(f.at(n)).isFile())
    f.spare = { 'data/cache/tools/grype/6/vulnerability.db': 7, 'data/harness/temp/tmpab12/big.bin': 7, 'data/temp/pro-m1R4Ng/chrome.dll': 7, 'data/harness/temp/py/job/x.py': 1, 'data/harness/temp/read-any/page.png': 30, 'data/harness/local/npm-cache/_cacache/x': 30, 'data/harness/local/pip/cache/x': 30, 'data/harness/cache/node-gyp/x': 30, 'data/harness/cache/attachments/request-images/ab/abcd': 30, 'data/cache/Partitions/old/Code Cache/js/x': 30, 'models/0123456789abcdef.gguf.part': 7, 'models/voice/0123456789abcdef.part': 7, '.setup/files/abc': 3, 'backups/chats-2026-12-02T00-00-00-000Z-abcdef.partial/data.json': 1 }
    for (const x in f.spare) f.put(x)
    return f
  }
  {
    const f = used('month')
    for (const day of [0.5, 2, 5, 15, 40]) {
      await f.tidy(day, { mine: ['browser-me'] })
      const wrong = Object.entries(f.spare).filter(([x, days]) => f.here(x) === day > days).map(([x]) => x)
      check(!wrong.length, 'After ' + day + ' days only what nobody needed for so long is gone', wrong)
    }
    check(f.mine.length > 15 && f.mine.every(f.here), 'Chats, projects, models, backups, sign-ins and settings stay', f.mine.filter((x) => !f.here(x)))
    const notes = fs.readdirSync(process.env.FINALCOMMAND_LOGS).map((n) => fs.readFileSync(path.join(process.env.FINALCOMMAND_LOGS, n), 'utf8')).join('')
    check(/storage_tidied/.test(notes) && !/vulnerability|report|session-a/.test(notes), 'The log says how much room it made and names no file')
    check((await f.tidy(40, { mine: ['browser-me'] })).room === 0, 'The second time there is nothing to do')
  }
  // On a drive that gets full it waits less.
  {
    const f = used('tight'), r = await f.tidy(2.5, { mine: ['browser-me'], left: 3 * GB })
    check(r.tight && !['data/cache/tools/grype/6/vulnerability.db', 'data/harness/temp/tmpab12/big.bin', 'models/0123456789abcdef.gguf.part'].some(f.here) && f.here('data/harness/local/npm-cache/_cacache/x') && f.mine.every(f.here), 'A full drive is cleared sooner, and the same things stay')
    await f.tidy(31, { mine: ['browser-me'], left: 3 * GB }); check(!f.here('data/harness/local/ms-playwright'), 'A browser that a script once fetched goes only there, after a month')
    check(r.left === 3 * GB + r.room && r.room > 0, 'It tells how much is free now')
  }
  // What is still needed stays: a download that goes on, a voice that arrives, an update that can be taken back, and what was used today.
  {
    const f = used('needed'); f.put('.setup/swap.json', '{}'); f.put('models/other.gguf.part')
    await f.tidy(40, { mine: ['browser-me', 'old'], loading: ['0123456789abcdef.gguf.part'], voice: false })
    check(f.here('models/0123456789abcdef.gguf.part') && !f.here('models/other.gguf.part'), 'A download that goes on keeps its file')
    check(f.here('models/voice/0123456789abcdef.part') && f.here('data/cache/Partitions/old/Code Cache/js/x'), 'So does the voice that arrives, and the browser that is open')
    check(f.here('.setup/files/abc'), 'An update that was cut off can still be taken back')
  }
  // A store that grew large goes before its time, but never while a program fills it.
  {
    const f = folder('store'), big = f.put('data/harness/local/pip/cache/big'), other = f.put('data/harness/local/uv/x')
    fs.truncateSync(big, 2.1 * GB); await f.tidy(0); check(f.here('data/harness/local/pip/cache/big'), 'While a program may still fill it, it stays')
    await f.tidy(1); check(!f.here('data/harness/local/pip') && fs.existsSync(other), 'Downloads of programs take 2 GB at most')
  }
  // Files that were sent in chats. They go after their last chat, and only when every chat could be read.
  {
    const f = folder('sent'), name = (x) => crypto.createHash('sha256').update(x).digest('hex'), home = 'data/harness/', v1 = home + 'attachments/v1/'
    const add = (x, text = x.repeat(100)) => { const sha = name(x), own = f.put(v1 + 'file-objects/' + sha.slice(0, 2) + '/' + sha, text), to = f.at(v1 + 'files/' + sha.slice(0, 2) + '/' + sha + '/' + x + '.pdf'); fs.chmodSync(own, 0o400); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.linkSync(own, to); return sha }
    const picture = (x) => { const sha = name(x); f.put(v1 + 'objects/' + sha.slice(0, 2) + '/' + sha, x); return sha }
    const has = (sha) => ['file-objects/', 'files/', 'objects/'].some((k) => f.here(v1 + k + sha.slice(0, 2) + '/' + sha))
    const line = (sha) => JSON.stringify({ type: 'user/message', data: { content: [{ type: 'file', attachment: { attachmentId: 'sha256:' + sha, name: 'x' } }] } }) + '\n'
    const kept = add('kept'), late = add('late'), lost = add('lost'), plain = add('plain'), seen = picture('seen'), unseen = picture('unseen'), noted = add('noted')
    // A chat is saved as several packed parts in a row. What was added last stands in the last one.
    const log = f.put(home + 'sessions/one/session-a/session.v4.jsonl.zstd', Buffer.concat([line(kept), '{"type":"start"}\n', line(seen), line(late)].map((x) => zlib.zstdCompressSync(Buffer.from(x)))))
    f.put(home + 'sessions/one/session-b/session.v3.jsonl', line(plain)); f.put(home + 'storages/casebooks.json', JSON.stringify({ file: 'C:\\x\\attachments\\v1\\files\\' + noted.slice(0, 2) + '\\' + noted + '\\noted.pdf' }))
    await f.tidy(20); check([kept, late, lost, plain, seen, unseen, noted].every(has), 'In the first month everything stays')
    const whole = fs.readFileSync(log); fs.writeFileSync(log, Buffer.concat([whole.subarray(0, 40), Buffer.from('damaged'), whole.subarray(47)]))
    await f.tidy(31); check([kept, late, lost, plain, seen, unseen, noted].every(has), 'While one chat cannot be read, everything stays')
    fs.writeFileSync(log, whole); const r = await f.tidy(31)
    check([kept, late, plain, seen, noted].every(has), 'What a chat or a note still names stays, also from the last part of a chat', [kept, late, plain, seen, noted].map(has))
    check(!has(lost) && !has(unseen) && r.what['files of deleted chats'] === 406, 'What no chat names is gone, with its second name', r.what)
  }
  // A chat is deleted for good, also when it once changed a file that is protected against writing.
  {
    const f = folder('deleted'), { RemovedChats } = require('../app/remove-chat.cjs'), id = 'session-aaaaaaaa-1111', home = f.at('data/harness')
    fs.chmodSync(f.put('data/harness/temp/undo/' + id + '/1-a.bak'), 0o444); f.put('data/harness/sessions/one/' + id + '/session.v4.jsonl')
    new RemovedChats(home).add([id]); new RemovedChats(home).start()
    check(!f.here('data/harness/temp/undo/' + id) && !f.here('data/harness/sessions/one/' + id) && !new RemovedChats(home).list().length, 'Nothing of it is left, and it is not tried again at every start')
  }
  // What takes the room, for Settings.
  {
    const f = folder('use'), put = (x, n) => f.put(x, 'x'.repeat(n))
    put('models/a.gguf', 5000); put('models/voice/main/a', 700); put('data/memory.db', 60); put('data/harness/sessions/one/a', 5); put('data/cache/kv/x', 1000); put('data/harness/temp/tmp/x', 200); put('logs/a.log', 30); put('backups/one/x', 400); put('runtime/x', 9999)
    fs.linkSync(f.at('models/a.gguf'), f.at('data/cache/same.gguf'))
    const u = await spare.use(f.root)
    check(u.models === 5000 && u.voice === 700 && u.chats === 65 && u.backups === 400 && u.temporary === 1230, 'Every file counts once and in its place', u)
  }
  // Copies before an update: three at most, and fewer of large ones.
  {
    const { keepChats } = require('../app/before-update.cjs'), recovery = require('../app/recovery.cjs'), f = folder('copies'), data = f.at('data'), all = () => (f.here('backups') ? fs.readdirSync(f.at('backups')).sort() : [])
    f.put('data/harness/sessions/one/session-a/session.v1.jsonl', 'a chat\n'); f.put('data/harness/storages/workspace.json', '{"tables":{"workspaces":{}},"global":{}}')
    let n = 0
    const grown = { ...recovery, snapshot: async (...a) => { const r = await recovery.snapshot(...a), big = path.join(f.at('backups'), r.name, 'big'); fs.writeFileSync(big, ''); fs.truncateSync(big, 0.6 * GB); n++; await new Promise((r) => setTimeout(r, 5)); return r } }
    await keepChats(data, '1'); const own = (await recovery.snapshot(data)).name
    for (const v of ['2', '3', '4', '5']) await keepChats(data, v, grown)
    check(n === 4 && all().length === 3 && all().includes(own), 'Of copies of 0.6 GB two stay, and the one that the person made', all())
    // The drive is full: the older one makes room, the newest stays until the new one is there.
    const before = all().filter((x) => x !== own), full = { ...grown, snapshot: async (...a) => { if (all().length > 2) throw Object.assign(Error('full'), { code: 'ENOSPC' }); return grown.snapshot(...a) } }
    const name = await keepChats(data, '6', full)
    check(all().join() === [own, before[1], name].sort().join(), 'On a full drive the oldest copy makes room for the new one', all())
    await require('assert').rejects(keepChats(data, '7', { ...recovery, snapshot: async () => { throw Object.assign(Error('full'), { code: 'ENOSPC' }) } }))
    check(all().includes(own) && all().includes(name), 'When that is not enough, the newest copy and the own one stay', all())
  }
  // Earlier versions of files: all chats together have a limit, and the last days stay.
  {
    const f = folder('undo'), old = process.env.DSH_HOME; process.env.DSH_HOME = f.at('data/harness')
    const run = require('child_process').spawnSync(process.execPath, ['-e', `
      const fs = require('fs'), path = require('path'), { tidyKept } = require(${JSON.stringify(path.resolve(__dirname, '../app/local-tools.cjs'))})
      const temp = path.join(process.env.DSH_HOME, 'temp'), day = (file, n) => { const t = new Date(Date.now() - n * 864e5); fs.utimesSync(file, t, t) }
      for (const [chat, n, days] of [['session-a', 1, 20], ['session-b', 2, 10], ['session-b', 3, 1]]) {
        const dir = path.join(temp, 'undo', chat), file = path.join(dir, n + '-a.bak'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, 'x'.repeat(1000)); day(file, days)
        const list = path.join(dir, 'stack.json'), now = fs.existsSync(list) ? JSON.parse(fs.readFileSync(list)) : []; fs.writeFileSync(list, JSON.stringify([...now, { path: 'a', backupFile: file }]))
      }
      // A file cannot be made older than today, so the clock goes on instead.
      const real = Date.now; Date.now = () => real() + 9 * 864e5
      const left = () => fs.readdirSync(path.join(temp, 'undo'), { recursive: true }).filter((n) => /bak$/.test(n)).length
      tidyKept(7, 1e9); const all = left(); tidyKept(30, 1500); const young = left(); tidyKept(7, 1500); console.log([all, young, left()].join())
    `], { encoding: 'utf8', windowsHide: true })
    if (old === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = old
    check(run.stdout.trim() === '3,3,1', 'The oldest versions make way when all together get too large, and none of the last days', [run.stdout, run.stderr.slice(-400)])
  }
  // The natural voice after a month with a light one.
  {
    const { Parts } = require('../app/voice/parts.cjs'), f = folder('voice'), parts = new Parts(f.at('v')), now = Date.now()
    f.put('v/main/talker.gguf'); f.put('v/main/done'); f.put('v/light/x')
    parts.rest(false, now); parts.rest(false, now + 29 * DAY); check(f.here('v/main/talker.gguf'), 'It stays for a month')
    parts.rest(true, now + 29 * DAY); parts.rest(false, now + 31 * DAY); check(f.here('v/main/talker.gguf'), 'Whoever went back to it starts a new month')
    parts.rest(false, now + 62 * DAY); check(!f.here('v/main') && f.here('v/light/x'), 'Then its room is free again, and the other voices stay')
    parts.rest(false, now + 99 * DAY); check(!f.here('v/main'), 'And nothing comes back by itself')
  }
  // The chat that waits for the model takes more than 1 GB. Only on a full drive it goes before somebody needs it.
  {
    const lighten = require('../app/engine.cjs').Engine.prototype.lighten, gone = [], keep = { discard: (x) => gone.push(x) }
    check(!lighten.call({ keep, slept: null }) && !lighten.call({ keep, slept: 'a', busy: true }) && !lighten.call({ keep, slept: 'a', loading: true }) && !gone.length, 'While the model works, or nothing waits, nothing happens')
    const e = { keep, slept: 'a' }; check(lighten.call(e) && gone.join() === 'a' && e.slept === null, 'Else the next question reads the chat again')
  }
  // Where the app does it.
  {
    const read = (x) => fs.readFileSync(path.join(__dirname, '..', 'app', x), 'utf8'), host = read('host.cjs'), boot = host.slice(host.indexOf('async function boot()'))
    check(boot.indexOf('spare.tidy(') > 0 && boot.indexOf('spare.tidy(') < boot.indexOf('.checkSpace(data)'), 'A full drive is cleared before the app refuses to open')
    check(/setTimeout\(clear, 12 \* 36e5\)/.test(host) && /\|\| working\(\) \|\| setup\.store\.working/.test(host), 'It comes back twice a day and waits for work that runs')
    check(/session-end'[^]{0,40}engine\.keep\.sweep\(\)/.test(host), 'The waiting chat does not stay behind when the PC is turned off')
    check(/'storageUse'/.test(read('bar-preload.cjs')) && /storageUse: \(\) =>/.test(host) && /api\.storageUse\(\)/.test(read('bar.js')), 'Settings shows what takes the room')
  }
  console.log('PASS: ' + count + ' storage checks')
})().catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => spare.gone(base))
