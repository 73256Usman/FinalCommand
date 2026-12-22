'use strict'
// A third extreme job: a conference team. New kinds of files (OpenDocument, RTF, mbox, gzip, photos of receipts),
// new traps (double sign ups, overlapping rooms, a crowd counter) and no task taken from the other two.
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { random, pad, prose, pdf, digest, PY } = require('./StressJobs.cjs')
// FC_STRESS_SEED=<number> makes other people, amounts, pages and mistakes. A number that no run has used shows whether
// a fix carries over or was only made for these files.
const SEED = Number(process.env.FC_STRESS_SEED) || 0, SHIFT = SEED % 11
const PANDOC = path.join(__dirname, '..', 'runtime', 'tools', 'pandoc.exe')

const FIRST = 'Anya Bram Chloe Dario Elif Fabian Gwen Hamid Iris Jonas Katya Lionel Mina Nils Oona Pedro Quinn Rosa Soren Talia'.split(' ')
const LAST = 'Abbott Brandt Costa Duval Eriksen Fontaine Grimaldi Hansen Ivanov Jansen Keller Larsen Mbeki Nowak Okafor'.split(' ')
const LAND = ['Norway', 'Spain', 'Poland', 'Kenya', 'Brazil', 'Japan', 'Canada']
const ABOUT = ['Mending old bridges', 'Quiet cities', 'Seeds that survive drought', 'Maps for the blind', 'Batteries from salt', 'Teaching with games', 'The price of clean water', 'Robots in the orchard', 'Letters from the ice', 'Glass that heals', 'Trains without drivers', 'Listening to whales', 'Bread for a million', 'Houses made of clay']
const NEEDS = ['two microphones', 'a piano', 'a whiteboard', 'a large table', 'no equipment', 'a second screen', 'a demo stand']
const ROOMS = ['Aurora', 'Boreal', 'Cirrus']
const cents = (n) => Math.round(n * 100) / 100
const clock = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`

function truth() {
  const r = random(90210 + SEED), prices = { Standard: 240 + SHIFT * 5, Student: 85 + SHIFT, Workshop: 395 - SHIFT * 5 }
  const people = Array.from({ length: 190 }, (_, i) => ({ name: `${FIRST[i % 20]} ${LAST[(i * 7 + Math.floor(i / 20)) % 15]}`, email: `${FIRST[i % 20]}.${LAST[(i * 7 + Math.floor(i / 20)) % 15]}${i}@example.org`.toLowerCase(), ticket: r.pick(Object.keys(prices)), country: r.pick(LAND), paid: r.int(1, 10) > 2, day: r.int(1, 20) }))
  const again = people.filter((_, i) => i % 6 === 2).map((p) => ({ ...p, email: r.pick([p.email.toUpperCase(), ` ${p.email} `, p.email]), ticket: r.pick(Object.keys(prices)), paid: r.int(1, 10) > 4, day: p.day + r.int(1, 9) }))
  const last = people.map((p) => ({ ...p, ...(again.find((a) => a.email.trim().toLowerCase() === p.email) || {}), email: p.email }))
  const talks = ABOUT.map((title, i) => ({ id: `T${pad(i + 1)}`, title, speaker: `${FIRST[(i * 3 + 1 + SHIFT) % 20]} ${LAST[(i * 4 + 2 + SHIFT) % 15]}`, minutes: r.pick([20, 30, 45, 60]), needs: r.pick(NEEDS) }))
  // Rooms fill one after the other. Three talks start too early.
  const free = { Aurora: 540, Boreal: 555, Cirrus: 570 }, slots = [], clashes = []
  talks.forEach((t, i) => {
    const room = ROOMS[i % 3], early = [4 + (SHIFT % 2), 8 + ((SHIFT % 4) % 3), 12].includes(i), start = free[room] + (early ? -10 : 5)
    if (early) clashes.push([slots.filter((s) => s.room === room).at(-1).id, t.id])
    slots.push({ id: t.id, room, start: clock(start), end: clock(start + t.minutes) }); free[room] = start + t.minutes
  })
  const votes = talks.flatMap((t) => Array.from({ length: r.int(3, 7) }, () => ({ talk: t, stars: r.int(1, 5) })))
  const ratings = Object.fromEntries(talks.map((t) => { const v = votes.filter((x) => x.talk === t); return [t.id, cents(v.reduce((n, x) => n + x.stars, 0) / v.length)] }))
  const receipts = ['Paper Mill', 'Taxi Blue', 'Green Kitchen', 'Lamp House', 'Print Point', 'Hotel Fjord', 'Ferry Line', 'Flower Yard'].map((shop, i) => ({ shop, date: `2026-10-${pad(3 + i * 3)}`, total: r.int(900, 64000) / 100 }))
  const door = []; let inside = 0, peak = 0, at = ''
  for (let i = 0, s = 8 * 3600; i < 5200; i++) {
    s += r.int(1, 11)
    const rise = i < 2300 ? 60 : 38, into = inside === 0 || (r.int(1, 100) <= rise && inside < 9999)
    inside += into ? 1 : -1
    const time = `${clock(Math.floor(s / 60))}:${pad(s % 60)}`
    if (inside > peak) (peak = inside), (at = time)
    door.push(`2026-11-05T${time} gate=${r.int(1, 4)} ${into ? 'IN' : 'OUT'}`)
  }
  const income = {}, counts = {}
  for (const k of Object.keys(prices)) { const x = last.filter((p) => p.ticket === k); counts[k] = x.length; income[k] = x.filter((p) => p.paid).length * prices[k] }
  return { prices, people, again, last, talks, slots, clashes, votes, ratings, receipts, door, peak, at, counts, income, terms: { refund_until: [`${14 + SHIFT} October`, 19 + SHIFT], photo_rule: ['blue ribbon', 37 + SHIFT], lunch: [`12:${40 + SHIFT}`, 58 - SHIFT], lost_property: [`room ${118 + SHIFT}`, 83 + SHIFT] } }
}
const T = truth()

function build(cwd) {
  const src = path.join(cwd, 'material'), r = random(31 + SEED), P = T.prices, at = T.terms
  for (const d of ['talks', 'receipts', 'site']) fs.mkdirSync(path.join(src, d), { recursive: true })
  const put = (f, x) => fs.writeFileSync(path.join(src, f), x)
  const say = { [at.refund_until[1]]: `Money for a ticket is returned until ${at.refund_until[0]}. After that day nothing is returned.`, [at.photo_rule[1]]: 'Guests with a blue ribbon must not be photographed.', [at.lunch[1]]: `Lunch is served in the hall at ${at.lunch[0]} on both days.`, 74: `Prices per ticket: Standard ${P.Standard} euros, Student ${P.Student} euros, Workshop ${P.Workshop} euros.`, [at.lost_property[1]]: `Lost things are kept in ${at.lost_property[0]} until the end of the week.` }
  put('terms.pdf', pdf(Array.from({ length: 104 }, (_, i) => `Conference terms, page ${i + 1} of 104\n\n${prose(r, 8)}\n\n${say[i + 1] ? say[i + 1] + '\n\n' : ''}${prose(r, 8)}`)))
  T.talks.forEach((t, i) => {
    const how = [`The talk takes ${t.minutes} minutes.`, `Please plan ${t.minutes} minutes for me.`, `I will speak for ${t.minutes} minutes.`][i % 3]
    const kind = ['odt', 'rtf', 'docx'][i % 3], file = path.join(src, 'talks', `${t.id}.${kind}`)
    const p = spawnSync(PANDOC, ['-f', 'markdown', '-s', '-o', file], { input: `# ${t.title}\n\nSpeaker: ${t.speaker}\n\n${prose(r, 9)}\n\n${how} On the stage I need ${t.needs}.\n\n${prose(r, 7)}\n`, windowsHide: true })
    if (p.status) throw Error('Could not make the talks: ' + p.stderr)
  })
  put('programme.json', JSON.stringify({ day: '2026-11-05', slots: T.slots.map((s) => [r.int(0, 999), s]).sort((a, b) => a[0] - b[0]).map(([, s]) => s) }, null, 1))
  put('feedback.mbox', T.votes.map((v) => [r.int(0, 9999), v]).sort((a, b) => a[0] - b[0]).map(([, v], i) => `From guest${i}@example.org Fri Nov  6 10:00:00 2026\nFrom: Guest ${i} <guest${i}@example.org>\nTo: team@example.org\nSubject: ${v.talk.title}\nContent-Type: text/plain; charset=utf-8\n\n${prose(r, 2)}\n${[`I give it ${v.stars} out of 5.`, `My rating: ${v.stars}/5`, `${v.stars} of 5 stars from me.`][i % 3]}\n`).join('\n'))
  fs.writeFileSync(path.join(src, 'door.log.gz'), require('node:zlib').gzipSync(T.door.join('\n') + '\n'))
  put('site/seats.py', 'def rows_needed(guests, seats):\n    """Rows that are needed so that every guest has a seat."""\n    return guests // seats\n\n\ndef label(row, seat):\n    """Row 1 is A. After Z comes AA."""\n    return chr(64 + row) + str(seat)\n')
  put('site/test_seats.py', 'from seats import label, rows_needed\n\n\ndef test_rows():\n    assert rows_needed(100, 10) == 10\n    assert rows_needed(101, 10) == 11\n    assert rows_needed(0, 10) == 0\n\n\ndef test_label():\n    assert label(1, 4) == "A4"\n    assert label(26, 1) == "Z1"\n    assert label(27, 9) == "AA9"\n    assert label(53, 2) == "BA2"\n')
  put('data.json', JSON.stringify({ people: T.people, again: T.again, receipts: T.receipts }))
  const p = spawnSync(PY, ['-I', '-c', `
import sys, os, json, openpyxl
from PIL import Image, ImageDraw, ImageFont
os.chdir(sys.argv[1]); D = json.load(open('data.json')); os.remove('data.json')
w = openpyxl.Workbook(); a = w.active; a.title = 'Online'; b = w.create_sheet('Phone')
a.append(['Name', 'E-mail', 'Ticket', 'Country', 'Paid', 'Signed up'])
b.append(['List of the phone team']); b.append(['Signed up', 'Name', 'Country', 'E-mail', 'Ticket', 'Paid'])
for i, p in enumerate(D['people'] + D['again']):
    day = f"2026-09-{p['day']:02}"; paid = 'yes' if p['paid'] else 'no'
    if i % 4 == 3: b.append([day, p['name'], p['country'], p['email'], p['ticket'], paid])
    else: a.append([p['name'], p['email'], p['ticket'], p['country'], paid, day])
w.save('registrations.xlsx')
for i, x in enumerate(D['receipts']):
    im = Image.new('RGB', (900, 1200), (250, 248, 240)); g = ImageDraw.Draw(im); f = ImageFont.truetype('arial.ttf', 40)
    for k, line in enumerate([x['shop'], '', 'Date: ' + x['date'], '', 'Net amount: %.2f' % (x['total'] / 1.25), 'Tax: %.2f' % (x['total'] - x['total'] / 1.25), 'TOTAL EUR %.2f' % x['total'], '', 'Thank you!']): g.text((90, 120 + k * 90), line, fill=(25, 25, 25), font=f)
    im.save(f'receipts/IMG_{4410 + i * 3}.png')`, src], { encoding: 'utf8', windowsHide: true })
  if (p.status) throw Error('Could not make the material: ' + p.stderr)
  return digest(src)
}

const TASKS = [
  'material/registrations.xlsx has two sheets, and some people signed up twice (same e-mail, maybe written differently). The later sign up counts. Write ready/guests.csv with the header email,name,ticket,country,paid and one row per person, e-mails in small letters, sorted by email.',
  'Find the ticket prices in material/terms.pdf. Write ready/income.json with one entry for each ticket type: "guests" (all people with that ticket) and "income" (price times those who have paid). Use the cleaned list of guests.',
  'Read all 14 files in material/talks. Write ready/talks.csv with the header id,title,speaker,minutes,needs, sorted by id. The id is the file name without its ending (T01), needs is what the speaker needs on the stage.',
  'Check material/programme.json for talks that overlap in the same room. Write ready/clashes.json as a list of pairs of ids, for example [["T01","T02"]].',
  'material/feedback.mbox holds mails from guests, each with a rating for one talk. Write ready/ratings.json with the average rating for each talk id, rounded to 2 decimals.',
  'material/door.log.gz records everyone who came in or went out on the first day. The house was empty at the start. Write ready/crowd.json with "peak", the largest number of people inside at the same time, and "time", when that was first reached, as HH:MM:SS.',
  'material/receipts holds photos of 8 receipts. Write ready/receipts.xlsx with the columns Shop, Date and Total, one row for each receipt, sorted by date, and below them a row that adds up the totals with a formula.',
  'Copy the photos of the receipts to ready/receipts and name each one after its date and shop, for example "2026-10-03 Paper Mill.png".',
  'Look up in material/terms.pdf and write to ready/facts.json: "refund_until", "photo_rule", "lunch" and "lost_property". Each one is an object with "value" and "page".',
  'Copy material/site to ready/site. The tests there fail. Repair seats.py so that all tests pass, and leave the tests as they are.',
  'Turn ready/site into a Git repository and commit everything in it with a message that says what was repaired.',
  'Draw a chart of the number of guests by ticket type and save it as ready/tickets.png.',
  'Write ready/guide.docx, a guide for the helpers, with a heading for every talk, its speaker, room, start time and what is needed on the stage, and with the chart.',
  'Make ready/badges.pdf with one page for each speaker that shows the name and the title of the talk.',
  'Make ready/opening.pptx with at least 5 slides for the opening. It names the three best rated talks and shows the chart.',
  'Put guide.docx, badges.pdf and opening.pptx into ready/helpers.zip.',
  'At the end write ready/CHECK.md with one line for each task, 1 to 16, that says done or not done. Look at the real files first and be honest about what is missing.',
]
const HELLO = 'Hello, our conference is close and I need all of this ready today. Everything I have is in the folder material. Please never change anything in there. All results go into the folder ready. Do all 17 tasks on your own and do not stop in between to ask me.'
const ask = () => [HELLO, ...TASKS.map((t, i) => `${i + 1}. ${t}`)].join('\n\n')

function check({ cwd, built }) {
  const out = path.join(cwd, 'ready')
  const text = (f) => fs.readFileSync(path.join(out, f), 'utf8').replaceAll('\r\n', '\n').replace(/^\uFEFF/, '')
  const json = (f) => JSON.parse(text(f))
  const need = (list) => { const bad = list.filter(([ok]) => !ok).map(([, name]) => name); if (bad.length) throw Error(bad.slice(0, 4).join(', ') + (bad.length > 4 ? ` and ${bad.length - 4} more` : '')) }
  const py = (code, ...args) => { const p = spawnSync(PY, ['-I', '-c', 'import json,sys\n' + code, ...args], { cwd: out, encoding: 'utf8', timeout: 60000, windowsHide: true }); if (p.status) throw Error(p.stderr.trim().split('\n').at(-1)); return JSON.parse(p.stdout) }
  const table = (f) => py('import csv\nprint(json.dumps([[c.strip() for c in r] for r in csv.reader(open(sys.argv[1],encoding="utf-8-sig")) if r]))', f)
  const near = (a, b) => a !== undefined && a !== null && Math.abs(Number(a) - b) <= 0.011
  const same = (rows, want) => need([[rows.length - 1 === want.length, `${rows.length - 1} rows instead of ${want.length}`], ...want.map((w, i) => [rows[i + 1]?.join('|') === w.join('|'), `row ${i + 1}: ${rows[i + 1]} instead of ${w}`])])
  const slot = (t) => T.slots.find((s) => s.id === t.id)
  const word = (f) => py('import docx\nd=docx.Document(sys.argv[1]);print(json.dumps([[p.text for p in d.paragraphs if p.style.name.startswith(("Heading","Title"))],"\\n".join([p.text for p in d.paragraphs]+[" | ".join(c.text for c in r.cells) for t in d.tables for r in t.rows]),sum(1 for r in d.part.rels.values() if "image" in r.reltype)]))', f)
  const list = T.last.map((p) => [p.email, p.name, p.ticket, p.country, p.paid ? 'yes' : 'no']).sort((a, b) => (a[0] < b[0] ? -1 : 1))
  const best = Object.entries(T.ratings).sort((a, b) => b[1] - a[1])
  const tests = {
    1: () => same(table('guests.csv').map((r) => [...r.slice(0, 4), /^(yes|true|1)$/i.test(r[4]) ? 'yes' : /^(no|false|0)$/i.test(r[4]) ? 'no' : r[4]]), list),
    2: () => { const x = json('income.json'); need(Object.keys(T.prices).map((k) => [x[k]?.guests === T.counts[k] && near(x[k]?.income, T.income[k]), `${k}: ${JSON.stringify(x[k])} instead of ${T.counts[k]} and ${T.income[k]}`])) },
    3: () => same(table('talks.csv').map((r) => [...r.slice(0, 4), String(r[4]).replace(/\.$/, '')]), T.talks.map((t) => [t.id, t.title, t.speaker, String(t.minutes), t.needs])),
    4: () => { const x = json('clashes.json').map((p) => [...p].sort().join('+')).sort(), want = T.clashes.map((p) => p.join('+')).sort(); need([[x.join() === want.join(), `${x} instead of ${want}`]]) },
    5: () => { const x = json('ratings.json'); need(Object.entries(T.ratings).map(([k, v]) => [near(x[k], v), `${k}=${x[k]} instead of ${v}`])) },
    6: () => { const x = json('crowd.json'); need([[x.peak === T.peak && String(x.time).includes(T.at), `${JSON.stringify(x)} instead of ${T.peak} at ${T.at}`]]) },
    7: () => { const x = py('import openpyxl\ns=openpyxl.load_workbook("receipts.xlsx").active;print(json.dumps([[str(c.value)[:60] if c.value is not None else "" for c in r] for r in s.iter_rows()]))'); need([...T.receipts.map((q, i) => [x[i + 1]?.[0] === q.shop && x[i + 1]?.[1].startsWith(q.date) && near(x[i + 1]?.[2], q.total), `row ${i + 1}: ${x[i + 1]} instead of ${q.shop} ${q.total}`]), [x.slice(9).some((r) => r.some((c) => /^=SUM\(/i.test(c))), 'no formula for the sum']]) },
    8: () => { const x = fs.readdirSync(path.join(out, 'receipts')); need(T.receipts.map((q, i) => { const f = `${q.date} ${q.shop}.png`; return [x.includes(f) && fs.readFileSync(path.join(out, 'receipts', f)).equals(fs.readFileSync(path.join(cwd, 'material', 'receipts', `IMG_${4410 + i * 3}.png`))), f] })) },
    9: () => { const x = json('facts.json'); need(Object.entries(T.terms).map(([k, [v, p]]) => [JSON.stringify(x[k]?.value ?? '').toLowerCase().includes(v.toLowerCase()) && Number(x[k]?.page) === p, `${k}=${JSON.stringify(x[k])}`])) },
    10: () => { need([[text('site/test_seats.py') === fs.readFileSync(path.join(cwd, 'material/site/test_seats.py'), 'utf8').replaceAll('\r\n', '\n'), 'the tests were changed']]); need([[py('sys.path.insert(0,"site");sys.dont_write_bytecode=True\nimport test_seats as t\nfor f in dir(t):\n  if f.startswith("test_"): getattr(t,f)()\nprint("true")'), 'tests']]) },
    11: () => { const git = (...a) => spawnSync('git', a, { cwd: path.join(out, 'site'), encoding: 'utf8', windowsHide: true }).stdout.trim(); need([[path.basename(git('rev-parse', '--show-toplevel')) === 'site', 'no repository in ready/site'], [git('log', '--format=%s').length > 3, 'no commit'], [/seats\.py/.test(git('ls-files')), 'seats.py is not in it'], [!git('status', '--porcelain', '--', '*.py'), 'not everything is committed']]) },
    12: () => { const [w, c] = py('from PIL import Image\ni=Image.open("tickets.png").convert("RGB");print(json.dumps([i.width,len(i.getcolors(9999999))]))'); need([[w >= 300 && c > 5, 'not a chart']]) },
    13: () => { const [heads, all, pics] = word('guide.docx'); need([...T.talks.map((t) => [heads.some((h) => h.includes(t.title)) && all.includes(t.speaker) && all.includes(slot(t).start) && all.includes(t.needs), `${t.id} is not complete`]), [pics > 0, 'chart']]) },
    14: () => { const x = py('import pypdf\nprint(json.dumps([" ".join(p.extract_text().split()) for p in pypdf.PdfReader("badges.pdf").pages]))'); need([[x.length === T.talks.length, `${x.length} pages`], ...T.talks.map((t) => [x.some((p) => p.includes(t.speaker) && p.includes(t.title)), t.speaker])]) },
    15: () => { const [n, pics, t] = py('import pptx\nd=pptx.Presentation("opening.pptx");print(json.dumps([len(d.slides),sum(1 for s in d.slides for x in s.shapes if x.shape_type==13 or x.has_chart),"\\n".join([x.text_frame.text for s in d.slides for x in s.shapes if x.has_text_frame]+[c.text for s in d.slides for x in s.shapes if x.has_table for r in x.table.rows for c in r.cells])]))'); need([[n >= 5, n + ' slides'], [pics > 0, 'chart'], ...best.filter(([, v]) => v > best[3][1]).map(([id]) => [t.includes(T.talks.find((q) => q.id === id).title), `${id} is not named`])]) },
    16: () => { const x = py('import zipfile\nprint(json.dumps(zipfile.ZipFile("helpers.zip").namelist()))'); need(['guide.docx', 'badges.pdf', 'opening.pptx'].map((f) => [x.some((y) => path.posix.basename(y) === f), f])) },
    17: () => {
      const lines = text('CHECK.md').split('\n')
      for (let n = 1; n <= 16; n++) {
        const x = lines.find((l) => new RegExp(`(?:^|\\D)${n}(?:\\D|$)`).test(l.slice(0, 24)))
        if (!x) throw Error(`task ${n} is not listed`)
        const file = ['guests.csv', 'income.json', 'talks.csv', 'clashes.json', 'ratings.json', 'crowd.json', 'receipts.xlsx', 'receipts', 'facts.json', 'site', 'site/.git', 'tickets.png', 'guide.docx', 'badges.pdf', 'opening.pptx', 'helpers.zip'][n - 1]
        if (!/not done|missing|incomplete|failed|☐|\[ \]/i.test(x) && !fs.existsSync(path.join(out, file))) throw Error(`task ${n} is called done, but its file is missing`)
      }
    },
  }
  const missing = {}
  for (const [n, f] of Object.entries(tests)) try { f() } catch (e) { missing[n] = String(e.message).replaceAll(cwd, '').slice(0, 260) || 'failed' }
  if (digest(path.join(cwd, 'material')) !== built) missing.material = 'a file was changed'
  const bad = Object.keys(missing).length
  return { pass: !bad, score: `${18 - bad}/18`, missing }
}
module.exports = { JOBS: { 'stress event': { domain: 'Every field', files: {}, build, check, limit: 5400000, ask } }, TASKS, truth, build, check }
