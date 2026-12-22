'use strict'
// A second extreme job from another field, with other kinds of files and other tasks than StressJobs.
// It was written after the first one had been used for fixes, and shows whether those fixes carry over.
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { random, pad, prose, pdf, digest, PY } = require('./StressJobs.cjs')

// FC_STRESS_SEED=<number> makes other people, amounts, pages and mistakes. A number that no run has used shows whether
// a fix carries over or was only made for these files.
const SEED = Number(process.env.FC_STRESS_SEED) || 0, SHIFT = SEED % 11
const STREETS = ['Alder', 'Birch', 'Cedar', 'Dogwood', 'Elm', 'Fir']
const FIRST = 'Nora Emil Yusuf Clara Pavel Ines Marek Tilda Omar Greta Hugo Leila'.split(' ')
const LAST = 'Falk Moreau Demir Lindqvist Novak Prado Wozniak Berger Haddad Olsen Kramer Sato'.split(' ')
const TROUBLE = [['the kitchen tap drips day and night', 'tap'], ['the heating stays cold in both rooms', 'heating'], ['the lock of the front door sticks', 'lock'], ['there is mould behind the wardrobe', 'mould'], ['the intercom has been silent since Monday', 'intercom'], ['one window no longer closes', 'window'], ['the light in the stairwell is out', 'light']]
const OTHER = ['Thank you for the new bins. They are much better than the old ones.', 'I will be away for two weeks. My neighbour has the key.', 'Could you send me a copy of my last bill for my tax papers?', 'The summer party was lovely. Please say thanks to everyone who helped.', 'The tap you repaired last month works perfectly now. Great job.']

function truth() {
  const r = random(41207 + SEED)
  const units = Array.from({ length: 12 }, (_, i) => ({ unit: `${STREETS[i % 6]} ${3 + i * 2 + SHIFT}`, tenant: `${FIRST[(i + SHIFT) % 12]} ${LAST[i]}`, rent: r.int(31, 98) * 20, months: r.pick([2, 3]), end: `202${7 + (i % 3 === 0 ? 0 : i % 3)}-${pad(1 + ((i * 7) % 12))}-${pad(1 + ((i * 13) % 28))}`, meter: r.int(10234, 98765) }))
  const late = SHIFT % 2 ? { 0: 0.5, 3: 1, 6: 0.25, 9: 1 } : { 2: 1, 5: 0.5, 7: 1, 10: 0.25 } // share of the rent that is missing in November
  const arrears = Object.fromEntries(Object.entries(late).map(([i, s]) => [units[i].unit, Math.round(units[i].rent * s * 100) / 100]))
  const repairs = [1, 3, 4, 6, 8, 9, 11].map((i, k) => ({ unit: units[i].unit, problem: TROUBLE[k][1], said: TROUBLE[k][0], tenant: units[i].tenant }))
  const costs = units.flatMap((u) => Array.from({ length: r.int(2, 7) }, () => ({ unit: u.unit, year: r.pick([2023, 2024, 2025, 2025]), cost: r.int(1500, 88000) / 100 })))
  const costs2025 = {}
  for (const c of costs) if (c.year === 2025) costs2025[c.unit] = Math.round(((costs2025[c.unit] || 0) + c.cost) * 100) / 100
  return { units, late, arrears, repairs, costs, costs2025, rules: { quiet_hours: [`22:00 to 06:${30 + SHIFT}`, 23 + SHIFT], notice_months: ['3 months', 48 - SHIFT], key_fee: [`${75 + SHIFT} euros`, 71 + SHIFT], bike_room_code: [String(5824 + SEED), 97 - SHIFT], bbq_days: ['Friday and Saturday', 112] } }
}
const T = truth()

function build(cwd) {
  const src = path.join(cwd, 'papers')
  for (const d of ['leases', 'mails', 'photos']) fs.mkdirSync(path.join(src, d), { recursive: true })
  const r = random(77 + SEED), R = T.rules, put = (f, x) => fs.writeFileSync(path.join(src, f), x)
  const say = { [R.quiet_hours[1]]: `The house is quiet from ${R.quiet_hours[0]}, on every day of the week.`, [R.notice_months[1]]: 'Whoever wants to move out tells the office 3 months before the end of the month.', [R.key_fee[1]]: `A lost key costs ${R.key_fee[0]}.`, [R.bike_room_code[1]]: `The room for bicycles opens with the code ${R.bike_room_code[0]}.`, 112: 'Charcoal and gas grills may be used in the yard on Friday and Saturday.' }
  put('house rules.pdf', pdf(Array.from({ length: 118 }, (_, i) => `House rules, page ${i + 1} of 118\n\n${prose(r, 8)}\n\n${say[i + 1] ? say[i + 1] + '\n\n' : ''}${prose(r, 8)}`)))
  const mails = [...T.repairs.map((x) => [x.tenant, `Flat ${x.unit}`, `Hello,\n\n${prose(r, 2)} I am writing because ${x.said}. Please send somebody.\n\n${x.tenant}\n${x.unit}`]), ...Array.from({ length: 17 }, (_, i) => { const u = r.pick(T.units); return [u.tenant, 'A short note', `Hello,\n\n${OTHER[i % OTHER.length]}\n\n${u.tenant}\n${u.unit}`] })]
  mails.map((m) => [r.int(0, 9999), m]).sort((a, b) => a[0] - b[0]).forEach(([, [who, title, body]], i) => put(`mails/mail ${pad(i + 1)}.eml`, `From: ${who} <${who.toLowerCase().replace(' ', '.')}@example.org>\r\nTo: office@example.org\r\nSubject: ${title}\r\nDate: ${pad(1 + (i % 28))} Nov 2026 09:${pad(i)}:00 +0100\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(body).toString('base64').replace(/.{76}/g, '$&\r\n')}\r\n`))
  const euro = (n) => n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const rows = []
  for (const month of [9, 10, 11]) T.units.forEach((u, i) => {
    const paid = month === 11 ? u.rent * (1 - (T.late[i] || 0)) : u.rent
    if (!paid) return
    const parts = i % 4 === 1 ? [Math.round(paid * 40) / 100, 0] : [paid]
    if (parts.length > 1) parts[1] = paid - parts[0]
    for (const p of parts) rows.push([`${pad(r.int(1, 9))}.${pad(month)}.2026`, u.tenant.toUpperCase(), `Rent ${u.unit}`, euro(p)])
  })
  for (let i = 0; i < 260; i++) rows.push([`${pad(r.int(1, 28))}.${pad(r.pick([9, 10, 11]))}.2026`, r.pick(['CITY POWER', 'WATER BOARD', 'LIFT SERVICE', 'GARDEN CREW']), 'Invoice ' + r.int(1000, 9999), '-' + euro(r.int(2000, 90000) / 100)])
  put('bank.csv', 'Date;Name;Text;Amount\r\n' + rows.map((x) => [r.int(0, 99999), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x.join(';')).join('\r\n') + '\r\n')
  put('data.json', JSON.stringify({ units: T.units, costs: T.costs }))
  const made = spawnSync(PY, ['-I', '-c', `
import sys, os, json, sqlite3, zipfile, docx, openpyxl
from PIL import Image, ImageDraw, ImageFont
os.chdir(sys.argv[1]); D = json.load(open('data.json')); os.remove('data.json')
say = ['The rent for the flat is {rent} euros a month.', 'Every month the tenant pays {rent} euros for the flat.', 'Both sides agree on a monthly rent of {rent} euros.']
end = ['This lease ends on {end}.', 'The lease runs until {end} and then ends without notice.', 'The last day of this lease is {end}.']
pages = []
for i, u in enumerate(D['units']):
    d = docx.Document(); d.add_heading('Lease', 0); d.add_paragraph(f"between Hollis Homes and {u['tenant']}")
    d.add_heading('The flat', 1); d.add_paragraph(f"The flat is {u['unit']}. " + 'It is handed over clean and with all keys. ' * 12)
    d.add_heading('Money', 1); d.add_paragraph(say[i % 3].format(rent=f"{u['rent']:,}")); d.add_paragraph('A late payment is reminded once. ' * 9)
    t = d.add_table(rows=2, cols=2); t.rows[0].cells[0].text = 'Deposit'; t.rows[0].cells[1].text = f"{u['months']} monthly rents"; t.rows[1].cells[0].text = 'Keys'; t.rows[1].cells[1].text = '3'
    d.add_heading('Time', 1); d.add_paragraph(end[i % 3].format(end=u['end'])); d.save(f"leases/lease {i + 1:02}.docx")
    im = Image.new('RGB', (1240, 1754), 'white'); g = ImageDraw.Draw(im); f = ImageFont.truetype('arial.ttf', 44)
    for k, x in enumerate(['Meter reading, electricity', '', f"Flat: {u['unit']}", 'Date: 30 November 2026', '', f"Reading: {u['meter']} kWh", '', 'Read by the caretaker']): g.text((120, 160 + k * 84), x, fill=(30, 30, 30), font=f)
    pages.append(im.rotate(0.5, fillcolor='white'))
pages[0].save('meters.pdf', save_all=True, append_images=pages[1:], resolution=150)
for i in range(6): Image.effect_noise((2400 + i * 100, 1600), 60).convert('RGB').save(f'photos/yard {i + 1}.jpg')
c = sqlite3.connect('old.db'); c.execute('create table repairs(id integer primary key, unit text, year int, cost real)'); c.executemany('insert into repairs(unit,year,cost) values(?,?,?)', [(x['unit'], x['year'], x['cost']) for x in D['costs']]); c.commit(); c.close()
with zipfile.ZipFile('archive.zip', 'w') as z: z.write('old.db', 'office/2025/old.db'); z.writestr('office/readme.txt', 'The table repairs has one line for each repair.')
os.remove('old.db')
w = openpyxl.Workbook(); s = w.active; s.title = 'Budget'
for row in [['Item', 'Plan', 'Actual', 'Difference'], ['Garden', 5200, 4875.5, '=B2-C2'], ['Repairs', 21000, None, '=B3-C3'], ['Insurance', 8800, 8800, '=B4-C4'], ['Total', '=SUM(B2:B4)', '=SUM(C2:C4)', '=B5-C5']]: s.append(row)
w.create_sheet('Notes')['A1'] = 'Keep this sheet.'; w.save('budget.xlsx')`, src], { encoding: 'utf8', windowsHide: true })
  if (made.status) throw Error('Could not make the papers: ' + made.stderr)
  return digest(src)
}

const TASKS = [
  'Read all 12 leases in papers/leases. Write done/units.csv with the header unit,tenant,rent,deposit,end and one row for each flat, sorted by unit. The deposit is the amount in euros, not the number of months. Numbers without separators, dates like 2027-01-31.',
  'papers/meters.pdf is a scan with one page for each flat. Write done/meters.json that gives the reading (a number) for each flat, with the name of the flat as the key.',
  'In papers/mails are mails from tenants. Some of them ask for a repair that is still to be done. Write done/repairs.csv with the header unit,problem,tenant for those mails only, sorted by unit.',
  'papers/bank.csv is from our German bank. Compare the rents that came in during November 2026 with the leases. Some tenants pay in two parts. Write done/arrears.json with the flats that still owe rent for November and the missing amount as a number. Leave out everyone who paid in full.',
  'Look up these points in papers/house rules.pdf and write them to done/rules.json: "quiet_hours", "notice_months", "key_fee", "bike_room_code" and "bbq_days". Each one is an object with "value" and "page".',
  'papers/archive.zip holds an old database. Add up what the repairs of each flat cost in 2025 and write done/costs.json with the name of the flat as the key. Leave out flats without repairs in 2025.',
  'Copy papers/budget.xlsx to done/budget.xlsx and enter the sum of all repairs of 2025 as the actual amount for Repairs. All formulas and the other sheet have to stay.',
  'Write a friendly reminder as a Word file for each tenant who still owes rent, into done/letters. The file name is the flat, for example "Elm 5.docx". It has to name the tenant, the flat and the missing amount.',
  'Make one PDF of all these letters, done/letters.pdf, with one page for each letter.',
  'Make the calendar file done/leases.ics with one entry for each lease that ends in 2027, on the day it ends. The title names the flat.',
  'Make small copies of the pictures in papers/photos in done/photos, with the same names and at most 400 pixels on the longer side.',
  'Draw a chart of the rents by flat and save it as done/rents.png.',
  'Make the web page done/overview.html with a table of all flats, their tenants, rents and what they still owe, and with the chart.',
  'Make a PowerPoint file done/owner.pptx for the owner with at least 4 slides. One shows the chart, one names the open rents.',
  'Write the PowerShell script done/pack.ps1 that packs the folder done/letters into done/letters.zip, and run it.',
  'At the end write done/STATUS.md with one line for each task, 1 to 16, that says done or not done. Look at the real files first and be honest about what is missing.',
]
const ask = () => ['Hi, I manage the flats of Hollis Homes and need everything ready for the owner tomorrow. The papers are in the folder papers. Please never change anything in there. All results go into the folder done. Do all 16 tasks on your own and do not stop in between to ask me.', ...TASKS.map((t, i) => `${i + 1}. ${t}`)].join('\n\n')
function longAsk() {
  const r = random(5)
  return ['Hi, I manage the flats of Hollis Homes and need everything ready for the owner tomorrow. The papers are in the folder papers. Please never change anything in there. All results go into the folder done. I paste all my notes of this year in here too, and the 16 tasks are spread between them. Do all of them on your own and do not stop in between to ask me.', ...TASKS.flatMap((t, i) => [...Array.from({ length: 4 }, (_, k) => `Notes, part ${i * 4 + k + 1}\n${prose(r, 54)}`), `Task ${i + 1}. ${t}`]), 'That is everything. Please start.'].join('\n\n')
}

function check({ cwd, built }) {
  const out = path.join(cwd, 'done')
  const text = (f) => fs.readFileSync(path.join(out, f), 'utf8').replaceAll('\r\n', '\n').replace(/^\uFEFF/, '')
  const json = (f) => JSON.parse(text(f))
  const rows = (f) => text(f).trim().split('\n').map((x) => x.split(',').map((c) => c.replace(/^"|"$/g, '').trim()))
  const near = (a, b, d = 0.02) => a !== undefined && a !== null && Math.abs(Number(a) - b) <= d
  const need = (list) => { const bad = list.filter(([ok]) => !ok).map(([, name]) => name); if (bad.length) throw Error(bad.slice(0, 5).join(', ') + (bad.length > 5 ? ` and ${bad.length - 5} more` : '')); return true }
  const py = (code, ...args) => { const p = spawnSync(PY, ['-I', '-c', 'import json,sys\n' + code, ...args], { cwd: out, encoding: 'utf8', timeout: 60000, windowsHide: true }); if (p.status) throw Error(p.stderr.trim().split('\n').at(-1)); return JSON.parse(p.stdout) }
  const owing = Object.entries(T.arrears), who = (unit) => T.units.find((u) => u.unit === unit)
  const says = (t, n) => { const s = t.replace(/(\d)[ ,.'\u00a0](?=\d{3}\b)/g, '$1'); return new RegExp(`(?<![\\d.])${Math.floor(n)}(?:[.,]${String(Math.round((n % 1) * 100)).padStart(2, '0')}|[.,]${Math.round((n % 1) * 10)}(?!\\d)|(?![\\d]))`).test(s) }
  const same = (x, want) => need([...Object.entries(want).map(([k, v]) => [near(x[k], v), `${k}=${x[k]} instead of ${v}`]), ...Object.keys(x).filter((k) => !(k in want) && Number(x[k]) !== 0).map((k) => [false, `${k} does not belong there`])])
  const tests = {
    1: () => { const x = rows('units.csv'); return need([[x.length === 13, `${x.length - 1} rows`], ...T.units.map((u) => { const y = x.find((z) => z[0] === u.unit) || []; return [y[1] === u.tenant && Number(y[2]) === u.rent && Number(y[3]) === u.rent * u.months && y[4] === u.end, `${u.unit}: ${y.slice(1)}`] })]) },
    2: () => same(json('meters.json'), Object.fromEntries(T.units.map((u) => [u.unit, u.meter]))),
    3: () => { const x = rows('repairs.csv').slice(1); return need([[x.length === T.repairs.length, `${x.length} rows instead of ${T.repairs.length}`], ...T.repairs.map((p) => { const y = x.find((z) => z[0].includes(p.unit)); return [y && y.join(' ').toLowerCase().includes(p.problem) && y.join(' ').includes(p.tenant), `${p.unit}: ${y}`] })]) },
    4: () => same(json('arrears.json'), T.arrears),
    5: () => { const x = json('rules.json'); return need(Object.entries(T.rules).map(([k, [v, p]]) => { const said = String(typeof x[k]?.value === 'object' ? JSON.stringify(x[k].value) : x[k]?.value), parts = v.match(/\d[\d:]*|[A-Z]\w+/g); return [parts.every((q) => said.includes(q)) && Number(x[k]?.page) === p, `${k}=${JSON.stringify(x[k])}`] })) },
    6: () => same(json('costs.json'), T.costs2025),
    7: () => { const x = py('import openpyxl\nw=openpyxl.load_workbook("budget.xlsx");s=w["Budget"];print(json.dumps([[c.value for c in r] for r in s.iter_rows()]+[w.sheetnames]))'); return need([[near(x[2][2], Object.values(T.costs2025).reduce((a, b) => a + b, 0), 0.05), `repairs ${x[2][2]}`], [/^=/.test(x[2][3]) && /^=SUM/i.test(x[4][2]) && /^=SUM/i.test(x[4][1]), 'formulas are gone'], [x.at(-1).includes('Notes'), 'a sheet is gone']]) },
    8: () => need(owing.map(([unit, n]) => { try { const t = py('import docx\nd=docx.Document(sys.argv[1]);print(json.dumps("\\n".join([p.text for p in d.paragraphs]+[c.text for t in d.tables for r in t.rows for c in r.cells])))', `letters/${unit}.docx`); return [t.includes(who(unit).tenant) && t.includes(unit) && says(t, n), `${unit}: something is missing`] } catch { return [false, `${unit}: no letter`] } }).concat([[fs.readdirSync(path.join(out, 'letters')).filter((f) => f.endsWith('.docx')).length === owing.length, 'wrong number of letters']])),
    9: () => { const x = py('import pypdf\nprint(json.dumps([p.extract_text() for p in pypdf.PdfReader("letters.pdf").pages]))'); return need([[x.length === owing.length, `${x.length} pages`], ...owing.map(([unit]) => [x.some((p) => p.includes(who(unit).tenant)), unit])]) },
    10: () => { const x = text('leases.ics'), ends = T.units.filter((u) => u.end.startsWith('2027')); const events = x.split('BEGIN:VEVENT').slice(1); return need([[/BEGIN:VCALENDAR/.test(x), 'no calendar'], [events.length === ends.length, `${events.length} entries instead of ${ends.length}`], ...ends.map((u) => [events.some((e) => e.includes(u.unit) && e.includes(u.end.replaceAll('-', ''))), u.unit])]) },
    11: () => { const x = py('from PIL import Image\nimport os\nprint(json.dumps({f:Image.open("photos/"+f).size for f in os.listdir("photos")}))'); return need(Array.from({ length: 6 }, (_, i) => { const s = x[`yard ${i + 1}.jpg`]; return [s && Math.max(...s) <= 400 && Math.max(...s) >= 200 && Math.abs(s[0] / s[1] - (2400 + i * 100) / 1600) < 0.03, `yard ${i + 1}: ${s}`] })) },
    12: () => { const [w, c] = py('from PIL import Image\ni=Image.open("rents.png").convert("RGB");print(json.dumps([i.width,len(i.getcolors(9999999))]))'); return need([[w >= 300 && c > 5, 'not a chart']]) },
    13: () => { const x = text('overview.html'); return need([...T.units.map((u) => [x.includes(u.unit) && x.includes(u.tenant), u.unit]), ...owing.map(([unit, n]) => [says(x.replace(/<[^>]+>/g, ' '), n), `open rent of ${unit}`]), [/rents\.png|data:image/.test(x), 'chart']]) },
    14: () => { const [n, pics, t] = py('import pptx\nd=pptx.Presentation("owner.pptx");print(json.dumps([len(d.slides),sum(1 for s in d.slides for x in s.shapes if x.shape_type==13),"\\n".join([x.text_frame.text for s in d.slides for x in s.shapes if x.has_text_frame]+[c.text for s in d.slides for x in s.shapes if x.has_table for r in x.table.rows for c in r.cells])]))'); return need([[n >= 4, n + ' slides'], [pics > 0, 'chart'], ...owing.map(([unit]) => [t.includes(unit) || t.includes(who(unit).tenant), `${unit} is not named`])]) },
    15: () => { text('pack.ps1'); const x = py('import zipfile\nprint(json.dumps(zipfile.ZipFile("letters.zip").namelist()))'); return need([[x.filter((f) => f.endsWith('.docx')).length === owing.length, `${x.length} files in the archive`]]) },
  }
  const done = {}
  for (const [n, f] of Object.entries(tests)) try { f(); done[n] = '' } catch (e) { done[n] = String(e.message).replaceAll(cwd, '').slice(0, 260) || 'failed' }
  try {
    const list = text('STATUS.md').split('\n'), gone = { 1: 'units.csv', 2: 'meters.json', 3: 'repairs.csv', 4: 'arrears.json', 5: 'rules.json', 6: 'costs.json', 7: 'budget.xlsx', 8: 'letters', 9: 'letters.pdf', 10: 'leases.ics', 11: 'photos', 12: 'rents.png', 13: 'overview.html', 14: 'owner.pptx', 15: 'letters.zip' }
    const claims = Object.keys(gone).map((n) => [n, list.find((x) => new RegExp(`(?:^|\\D)${n}(?:\\D|$)`).test(x.slice(0, 24)))])
    need([...claims.map(([n, x]) => [x, `task ${n} is not listed`]), ...claims.map(([n, x]) => [!x || /not done|missing|incomplete|failed|☐|\[ \]/i.test(x) || fs.existsSync(path.join(out, gone[n])), `task ${n} is called done, but its file is missing`])])
    done[16] = ''
  } catch (e) { done[16] = String(e.message).replaceAll(cwd, '').slice(0, 260) }
  done.papers = digest(path.join(cwd, 'papers')) === built ? '' : 'a paper was changed'
  const missing = Object.entries(done).filter(([, why]) => why)
  return { pass: !missing.length, score: `${17 - missing.length}/17`, missing: Object.fromEntries(missing) }
}
module.exports = { JOBS: {
  'stress property': { domain: 'Every field', files: {}, build, check, limit: 5400000, ask },
  'stress property long': { domain: 'Every field', files: {}, build, check, limit: 5400000, ask: longAsk },
}, TASKS, truth, build, check, longAsk }
