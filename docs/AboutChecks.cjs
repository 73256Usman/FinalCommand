'use strict'
// Checks for what the app learns about the person across chats.
const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { learn, undo, profile, facts, nameless, list, sentences } = require('../app/about-me.cjs')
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
  check(/name: Usman/.test(facts(file)) && /sells cars/.test(facts(file)) && !/style/.test(facts(file)), 'A question about the person gets all of it, without the rules for answers')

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

  const mail = 'Hello, my name is Petra Klein and I work at Bauhaus.\nI live in Linz.'
  for (const s of ['Answer this mail for me: ' + mail, 'Can you check the following?\n' + mail, 'My landlady wrote me: ' + mail, 'Here is the review. ' + mail, 'please summarise this letter\n' + mail]) check(!sentences(s).some((x) => /Petra|Bauhaus|Linz/.test(x)), 'A pasted mail is not about the person: ' + s.slice(0, 30))
  for (const s of ['Help me answer this email\n' + mail, 'Got this email: ' + mail, 'I got this mail from a customer:\n' + mail, 'Answer the following mail: ' + mail, 'please answer the mail below.\n' + mail, 'A customer writes in his review: ' + mail]) check(!sentences(s).some((x) => /Petra|Bauhaus|Linz/.test(x)), 'A pasted mail in other words is not about the person: ' + s.slice(0, 30))
  for (const s of ['My boss wrote me yesterday. I work at Siemens as a planner.', 'Read this. I am vegetarian, so no meat recipes.', 'Review this plan. I am a teacher and I need it simple.', 'Here is my application: I am a nurse from Leeds.', 'My sister sent me a recipe, and I am allergic to nuts.', 'Summarize this for me, I am a lawyer', 'This is the text I wrote. My name is Eva.', 'Answer these in German please, I am from Hamburg.']) check(sentences(s).some((x) => /\bI (?:am|work)|Eva/.test(x)), 'What a person says about themselves still counts: ' + s)
  check(sentences('I am a nurse in Leeds. Answer this mail for me: ' + mail).join() === 'I am a nurse in Leeds.', 'What stands before it still counts')
  // A letter speaks to somebody else, also without a word before it and also in German.
  for (const s of ['Dear Sir, my name is Petra Klein and I work at Bauhaus.', 'Hello Mr. Smith,\nI am Petra Klein from Linz and I would like to apply.', 'Hallo Frau Meier,\nich arbeite bei Bauhaus und wohne in Linz.', 'Sehr geehrte Damen und Herren,\nmein Name ist Petra Klein.', 'Beantworte diese Mail für mich: Hallo, mein Name ist Petra Klein und ich arbeite bei Bauhaus.', 'Hi team,\nI moved to Linz last month and I work nights now.', 'Diese Nachricht habe ich bekommen:\nIch arbeite bei Bauhaus.', 'Übersetze das ins Englische: Ich arbeite bei Bauhaus und wohne in Linz.', 'To whom it may concern, my name is Petra Klein and I work at Bauhaus.', 'Good morning Dr. Weber,\nI am the new nurse at Bauhaus.', 'Dear hiring manager,\nmy name is Petra Klein and I live in Linz.', 'Ich habe diese Mail bekommen:\nHallo, ich bin Petra Klein und arbeite bei Bauhaus.']) check(!sentences(s).some((x) => /Petra|Bauhaus|Linz/.test(x)), 'A letter is not about the person: ' + s.slice(0, 30))
  for (const s of ['Hello, my name is Sam and I am a nurse.', "Hi! I'm Sam from Leeds.", 'Hey I am Sam, a teacher from Kiel', 'Hi Claude, I am Sam and I work at Siemens.', 'Hallo, ich bin Sam und arbeite als Schreiner.', 'Guten Tag, ich bin Sam, Lehrerin in Kiel.', 'Hi there, I am Sam and I work at Siemens.', 'Hello AI, I am Sam and I work at Siemens.', 'Hallo Computer, ich bin Sam und arbeite als Schreiner.', 'Hi FinalCommand, I am Sam and I work at Siemens.']) check(sentences(s).some((x) => /Sam/.test(x)), 'A greeting to the app is no letter: ' + s)
  await tell('Dear Sir,\nmy name is Petra Klein.\nI look forward to your answer.', 'name | Petra Klein')
  check(/Usman/.test(profile('', { file })) && !/Petra/.test(profile('', { file })), 'A longer text never replaces the name that is known')
  got = await tell('my name is Osman, not Usman', 'name | Osman')
  check(got.length === 1 && /Osman/.test(profile('', { file })), 'The person can still correct it')
  undo(got, file)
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
  // 118: what holds for one file, one answer or one piece of work is no rule for every chat, also when it is said twice.
  for (const [i, [s, rule]] of Object.entries([
    ['Read sales_w14/orders.csv and add the totals. Never edit or modify sales_w14/pricebook_locked.csv.', 'Never edit or modify sales_w14/pricebook_locked.csv'],
    ['Never edit or modify sales_w14/pricebook_locked.csv.', 'Never edit or modify sales_w14/pricebook_locked.csv'],
    ['Calculate 12 * 7. Reply with the exact single word CONFIRMED.', 'Reply with the exact single word CONFIRMED'],
    ['Say "ready" when you have read it.', 'Say "ready"'],
    ['Do not touch column C, only answer in numbers.', 'Do not touch column C'],
  ])) {
    const all = [...(await tell(s, 'style | ' + rule, 'one' + i)), ...(await tell(s, 'style | ' + rule, 'two' + i))]
    check(!all.length && !profile('', { file }).includes(rule), 'It belongs to the job at hand: ' + s)
  }
  got = await tell('List the three largest cities of Peru as JSON. Do not use markdown fences.', 'style | Do not use markdown fences', 'p')
  check(!got.length, 'An order beside a piece of work is not a rule yet')
  got = await tell('What is the capital of Chile? Do not use markdown fences.', 'style | Do not use markdown fences', 'q')
  check(got.length === 1, 'Said beside work in a second chat, it is one')
  undo(got, file)
  for (const [i, [s, rule]] of Object.entries([['Summarize the news. From now on, never use emojis.', 'Never use emojis'], ['Why do you keep using tables? Stop using tables.', 'Stop using tables'], ['Never say "delve".', 'Never say "delve"'], ['I use Node.js, never suggest Deno.', 'Never suggest Deno'], ['From now on save every export as report.csv', 'Save every export as report.csv'], ['Always answer in JSON.', 'Always answer in JSON'], ['Fix my cv. Always use British spelling.', 'Always use British spelling']])) {
    got = await tell(s, 'style | ' + rule, 'far' + i)
    check(got.length === 1, 'A rule for every chat still counts at once: ' + s)
    undo(got, file)
  }
  const bad = db.saveMemory({ scope: 'global', key: 'about:style:reply-word', content: 'Reply with the exact single word CONFIRMED' }, file)
  check(!/CONFIRMED/.test(profile('', { file })) && list(file).some((m) => /CONFIRMED/.test(m.content)), 'One that an earlier version kept no longer steers a chat, and the person still sees it')
  db.deleteMemory(bad.id, file)
  // 181: how one answer has to end, start or look is no rule for the next chats, also when it is said twice.
  for (const [i, [s, rule]] of [
    ['Give me a poem about California. The very end of your entire response should read exactly like: your love, and thanks.', 'End responses with "your love, and thanks."'],
    ['End your answer with the exact phrase: Is there anything else I can help with?', 'End answers with "Is there anything else I can help with?"'],
    ['Your answer must contain exactly 3 bullet points.', 'Use exactly 3 bullet points in answers'],
    ['In your response, the word snow should appear at least 3 times.', 'Use the word snow at least 3 times'],
    ['Wrap your entire response in double quotation marks.', 'Wrap responses in double quotation marks'],
    ['Please begin with "Dear Sir" and keep it formal.', 'Begin with "Dear Sir"'],
  ].entries()) {
    const first = await tell(s, 'style | ' + rule, 'one' + i), second = await tell(s, 'style | ' + rule, 'two' + i)
    check(!first.length && !second.length, 'The shape of one answer is no lasting rule: ' + s)
  }
  for (const [s, rule] of [['Always end your answers with "Stay safe".', 'End answers with "Stay safe"'], ['Start every answer with "Hi there".', 'Start answers with "Hi there"'], ['Keep your answers formal.', 'Keep answers formal']]) {
    got = await tell(s, 'style | ' + rule, 'last')
    check(got.length === 1 && profile('', { file }).includes(rule), 'One for all answers is: ' + s)
    undo(got, file)
  }
  // Earlier versions also lost the last quotation mark.
  for (const content of ['End responses with "your love, and thanks."', 'End responses with "your love, and thanks.']) {
    const ending = db.saveMemory({ scope: 'global', key: 'about:style:end-love', content, tags: 'about the user' }, file)
    check(!/your love/.test(profile('', { file })), 'An ending that an earlier version kept no longer steers a chat')
    db.deleteMemory(ending.id, file)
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
  db.saveMemory({ scope: 'global', key: 'about:preference:word', content: 'Reply with the exact single word CONFIRMED' }, file)
  check(/^job: The user sells cars/.test(facts(file)) && !/CONFIRMED/.test(facts(file)) && facts(file).length <= 1500, 'Who the person is comes before the forty newer facts, and an old order is no fact')
  check(!sentences('x'.repeat(200000)).length, 'A huge message is no problem')
  db.saveMemory({ scope: 'global', key: 'about:name', content: 'Jonas Weber' }, file)
  const sent = (query, ask, account = 'tarik') => nameless(query, ask, { file, account })
  check(sent('Tarik location city country', 'Where do I live and what is the weather there?') === 'location city country' && sent("Jonas Weber's job in Leeds", 'What is my job?') === 'job in Leeds' && sent('Jonas', 'who am I') === '' && sent('Weber Manchester address', 'where do I live?') === 'Manchester address' && sent('jonasweber security', 'what is my job?') === 'security', 'The name of the person who asks never goes into a search')
  db.saveMemory({ scope: 'global', key: 'about:city', content: 'Leeds' }, file)
  check(sent('Tarik Leeds work', 'What is my job?') === 'Leeds work' && sent('meaning of the name Tarik', 'What does my name mean?') === 'meaning of the name Tarik' && sent('Michael Jackson age at death', 'How old was he?', 'michael') === 'Michael Jackson age at death' && sent('GCSE maths mark scheme 2024', 'where is it?', 'mark') === 'GCSE maths mark scheme 2024' && sent('Dell XPS 13 driver', 'my laptop has no sound', 'Dell') === 'Dell XPS 13 driver' && sent('van rental prices 2026', 'how much is it?', 'piet van 2026') === 'van rental prices 2026', 'Somebody else with that name, a word and a wish of their own stay')
  const other = (query, ask, before) => nameless(query, ask, { file, account: 'x', before })
  check(other('metformin dose Anna Schulz patient', 'double check the metformin dose for my patient Anna Schulz') === 'metformin dose patient' && other('Anna Schulz metformin', 'Patient: Anna Schulz, 67 years, metformin dose?') === 'metformin' && other('Leila Haddad visa Canada', 'what visa does my wife Leila Haddad need for Canada') === 'visa Canada' && other('Maria da Silva gout diet', 'My old patient Maria da Silva has gout, what diet helps?') === 'gout diet' && other('Anna Schulz nausea', 'What can I give my patient Anna Schulz for nausea?') === 'nausea' && other("Mia Torres' birthday hiking", 'a present for my best friend Mia Torres, she hikes') === "' birthday hiking" && other('metformin Anna Schulz kidney', 'and with kidney failure?', 'the patient Anna Schulz takes metformin') === 'metformin kidney', 'The name of a patient or a friend never goes into a search')
  for (const [query, ask, before] of [['Student Loan Forgiveness 2026', 'how do I apply for my student loan forgiveness?'], ['National Patient Safety Goals 2026', 'What are the National Patient Safety Goals?'], ['Apple Watch vs Garmin', 'Which is better for my mom, Apple Watch or Garmin?'], ['African American hypertension drug', 'My patient is African American, which blood pressure drug should he start with?'], ["Jehovah's Witness albumin", "My patient is Jehovah's Witness, can she get albumin?"], ['Tylenol PM vs Advil', 'Which is safer for my patient, Tylenol PM or Advil?'], ['Uber Eats another city', 'How do I order my mom Uber Eats from another city?'], ['Tylenol Extra Strength dose', 'Can I give my patient Tylenol Extra Strength twice a day?'], ['Karl Meier Siemens', 'Our new manager Karl Meier comes from Siemens. Look him up.'], ['Martin Luther life', 'Who was Martin Luther?', 'My colleague Martin Luther is ill, write him a card.']]) check(other(query, ask, before) === query, 'This search stays as it is: ' + query + ' became ' + other(query, ask, before))
  check(other('Karl Meier LinkedIn', 'look up my new boss Karl Meier') === 'Karl Meier LinkedIn' && other('Taylor Swift tickets', 'get my friend Taylor Swift tickets') === 'Taylor Swift tickets' && other('Harry Potter party ideas', 'my daughter Harry Potter birthday party ideas') === 'Harry Potter party ideas' && other('Lyme Disease Treatment', 'the patient Lyme Disease treatment') === 'Lyme Disease Treatment' && other('Metformin Hydrochloride dose', 'can I give my patient Metformin Hydrochloride') === 'Metformin Hydrochloride dose' && other('High Blood Pressure diet', 'my patient has high blood pressure') === 'High Blood Pressure diet' && other('Marie Curie', "who was Marie Curie's patient friend") === 'Marie Curie', 'A name that the person wants searched, and other words, stay')
  check(sent('Tarik Ramadan books', 'books by Tarik Ramadan') === 'Tarik Ramadan books' && sent('weather Leeds today', 'weather?') === 'weather Leeds today' && sent('admin rights in Windows 11', 'how do I get them?', 'Admin') === 'admin rights in Windows 11' && sent('Weberian bureaucracy', 'what is it?') === 'Weberian bureaucracy', 'A name in the request is meant, and other words stay')
  console.log(n + ' checks of what the app knows about the person passed.')
}
run().catch((e) => ((process.exitCode = 1), console.error(e))).finally(() => {
  try { db.openDb(file).close() } catch {}
  fs.rmSync(dir, { recursive: true, force: true })
})
