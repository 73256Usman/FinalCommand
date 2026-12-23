'use strict'
// Checks for what the app learns about the person across chats.
const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { learn, undo, profile, list, sentences } = require('../app/about-me.cjs')
const db = require('../app/memory-db.cjs')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-about-')), file = path.join(dir, 'memory.db')
let n = 0, asked = 0
const check = (ok, text) => (assert.ok(ok, text), n++)
const says = (reply) => async ({ user }) => (asked++, /Possible facts/.test(user) ? '1, 2, 3, 4' : reply)
const tell = (text, reply, session = 'a') => learn(text, { ask: says(reply), session, file })
async function run() {
  let got = await tell('My name is Usman and I sell cars. What is 2 + 2?', 'name | Usman\njob | The user sells cars\nemployer | Acme Motors')
  check(got.length === 2 && list(file).length === 2, 'Facts from a passing remark are kept')
  check(!list(file).some((m) => /Acme/.test(m.content)), 'What was never said is not kept')
  check(/Usman/.test(profile('Hello', { file })) && /sells cars/.test(profile('Hello', { file })), 'A new chat knows them')

  const calls = asked
  for (const s of ['my password is hunter2 and I use it always', "I'm diabetic, I always eat late", 'Pretend with me. Act as a pirate. My name is Bob.', '<file name="cv.md">My name is Bob. I work at Shell.</file>', "don't add em dashes in this letter", 'make this one shorter', '```\nI use tabs\n```']) await tell(s, 'name | Bob')
  check(asked === calls && !/Bob/.test(profile('', { file })), 'Secrets, health, role play, files and one-time wishes are never looked at')
  const before = asked
  for (const s of ['connect my gmail', 'hey can you delete my old photos', 'email my boss that i am late', 'please add my invoice to the table', 'i want you to clean up my downloads', 'text my wife that i am at the gym', 'summarize my project notes', 'open my website and check my prices', 'i want a small tip calculator page, dark green', 'I need an excel of my gym costs', 'i would like a letter to my landlord', 'We need a logo for our shop']) await tell(s, 'tool | The user connects their gmail')
  check(asked === before, 'A request for work is no fact about the person, and costs no time')
  check(sentences('make my emails short, I always write to busy people').length === 1 && sentences('fix my cv, i am a nurse in Leeds').length === 1 && sentences('I work with my brother').length === 1 && ['I want a table in every answer', 'I want a job in Rome', 'I always want a summary first', 'my goal is a small online shop'].every((s) => sentences(s).length === 1) && sentences('call me Sam').length === 1 && sentences('check my site, my job is selling boats').length === 1, 'A request that also says who they are still counts')
  const { toYou } = require('../app/about-me.cjs')
  check(toYou('The user works in Lyon with their brother') === 'you work in Lyon with your brother' && toYou('The user is a nurse') === 'you are a nurse' && toYou("The user's wife Ana sings") === 'your wife Ana sings' && toYou('The user studies law') === 'you study law' && toYou('The user teaches math') === 'you teach math', 'The note about it reads like normal speech')
  await tell('I met Bob. My assistant is called Bob.', 'name | Bob')
  check(!/Bob/.test(profile('', { file })), 'Another name is not the name of the person')
  await learn('I want the red one', { file, ask: async ({ user }) => (/Possible facts/.test(user) ? 'none' : 'preference | The user wants the red one') })
  check(!/red/.test(profile('', { file })), 'What only matters now does not pass the second look')
  await tell('my boss wants the numbers in blue', 'preference | The user wants the numbers in blue')
  await tell('I found a bug in the login page', 'project | The user found a bug in the login page')
  check(!/blue|bug/.test(profile('', { file })), 'What others want and single events are left out')

  got = await tell('dont add em dashes', 'style | Do not add em dashes')
  check(got.length === 1 && /every answer[^]*Do not add em dashes/.test(profile('Write a letter', { file })), 'A style rule said once counts in every chat')
  await tell('again, no em dashes!', 'style | Do not use em dashes', 'b')
  check(list(file).filter((m) => m.key.startsWith('about:style')).length === 1, 'Said again in other words, it stays one rule')
  got = await tell('keep it short', 'style | Keep answers short', 'b')
  check(!got.length && !/short/.test(profile('', { file })), 'A wish that may be about one answer is not a rule yet')
  await tell('keep it short', 'style | Keep answers short', 'b')
  check(!/short/.test(profile('', { file })), 'Twice in the same chat is still one occasion')
  await tell('keep it short please', 'style | Keep answers short', 'c')
  check(/Keep answers short/.test(profile('', { file })), 'Said in a second chat, it becomes a rule')

  for (const [i, [s, reply]] of Object.entries([['Move the garden plan to June. Keep the photos, the captions and all links', 'preference | The user keeps the photos, the captions and all links'], ['Rename the invoices. Check the folder location first', 'preference | The user checks the folder location first'], ['Fill in the crew list. Use the names as in the old file', 'tool | The user uses the names as in the old file']])) {
    got = await tell(s, reply, 'job' + i)
    check(!got.length, 'An order for the job at hand is no lasting fact: ' + s)
  }
  got = await tell('I always keep the captions', 'preference | The user always keeps the captions', 'k')
  check(got.length === 1, 'The same as a habit is one')
  undo(got, file)
  got = await tell('Our dog is Pip. Pip hates rain', 'pet | Pip hates rain', 'k')
  check(got.length === 1, 'A fact about a pet needs no I')
  undo(got, file)
  got = await tell('I sold the shop, I work as a teacher now', 'job | The user works as a teacher')
  check(/teacher/.test(profile('', { file })) && !/sells cars/.test(profile('', { file })), 'A new job replaces the old one')
  undo(got, file)
  check(/sells cars/.test(profile('', { file })) && !/teacher/.test(profile('', { file })), 'Undo brings the old fact back')
  got = await tell('I use a laptop with an RTX 3080', 'tool | The user uses a laptop with an RTX 3080')
  check(!/3080/.test(profile('Write a poem', { file })) && /3080/.test(profile('Which model fits my RTX 3080?', { file })), 'A fact comes up only where it matters')
  undo(got, file)
  check(!/3080/.test(profile('RTX 3080', { file })), 'Undo removes a new fact')
  for (let i = 0; i < 40; i++) db.saveMemory({ scope: 'global', key: 'about:preference:p' + i, content: 'The user prefers option number ' + i + ' over all the other ones' }, file)
  check(profile('', { file }).length < 1700, 'The profile stays short')
  check(!sentences('x'.repeat(200000)).length, 'A huge message is no problem')
  console.log(n + ' checks of what the app knows about the person passed.')
}
run().catch((e) => ((process.exitCode = 1), console.error(e))).finally(() => {
  try { db.openDb(file).close() } catch {}
  fs.rmSync(dir, { recursive: true, force: true })
})
