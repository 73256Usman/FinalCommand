'use strict'
// "Make it look better with proper currency formatting" (issue 148): the workbook of this chat is changed, and no second one lies beside it.
// Each is checked with what the report shows and with requests where two files are right.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert')
const app = (n) => require('../app/' + n)
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-same-file-'))), home = path.join(temp, 'home')
for (const d of [path.join(home, 'storages')]) fs.mkdirSync(d, { recursive: true })
// Files in the temporary folder of the PC are no files of the person, so this project needs another one.
Object.assign(process.env, { DSH_HOME: home, TEMP: path.join(home, 'temp'), TMP: path.join(home, 'temp'), FC_KEEP: path.join(home, 'temp', 'undo', 'commands') })
fs.mkdirSync(process.env.TEMP, { recursive: true })
let count = 0
const failed = [], check = (ok, what, got) => { count++; if (!ok) failed.push(what + (got === undefined ? '' : ': ' + JSON.stringify(got)?.slice(0, 700))) }
const local = app('local-tools.cjs'), wish = app('wish.cjs'), wait = (ms) => new Promise((r) => setTimeout(r, ms))
// Each chat has a folder of its own: Windows gives a file that is made again under the same name the time of the first one.
let chats = 0, chat = '', dir = ''
const there = () => fs.readdirSync(dir).sort().join(' '), start = () => { chat = 'c' + ++chats; dir = path.join(temp, 'project', chat); fs.mkdirSync(dir, { recursive: true }) }
const says = async (ask) => { wish.save(home, chat, ask); await wait(40) }, run = (code) => local.runPython({ code, root: dir, cwd: dir, chat, timeoutMs: 60000 })
const plan = 'from fc_budget import plan; plan("Budget.xlsx", income=["Salary", "Freelance"], costs={"Housing": ["Rent", "Power"], "Food": ["Groceries"]})'
const pretty = (to, from = 'Budget.xlsx', more = '') => `from openpyxl import load_workbook\nfrom openpyxl.styles import Font\nwb = load_workbook("${from}")\nfor ws in wb:\n    for c in ws[1]: c.font = Font(bold=True, color="FF0000")\n${more}\nwb.save("${to}")\nprint(load_workbook("${to}").sheetnames)`
// A chat that made the budget and then gets the second request.
async function second(ask, code, first = plan) { start(); await says('can you make me a budgeting spreedsheet'); await run(first); const before = there(); await says(ask); const r = await run(code); return { ...r, before, after: there(), said: (r.fileChanges || []).join('; ') } }

async function same() {
  const ask = 'can you make it look better with proper currency formatting'
  for (const to of ['Budget_formatted.xlsx', 'Budget_v2.xlsx', 'Budget - Final.xlsx', 'budget_new.xlsx', 'Budget_updated_2.xlsx']) {
    const r = await second(ask, pretty(to))
    check(r.exitCode === 0 && r.after === 'Budget.xlsx' && /^changed Budget\.xlsx \(the script had named it /.test(r.said) && /name only that in the answer/.test(r.said), '148: the result stands in the file of the chat, not in ' + to, [r.after, r.said, r.stderr])
    const look = await run('from openpyxl import load_workbook\nws = load_workbook("Budget.xlsx").worksheets[0]\nprint(ws["A1"].font.color.rgb)')
    check(/FF0000/.test(look.stdout), '148: and with the change', look)
  }
  // The way back stays open.
  const list = fs.readFileSync(path.join(home, 'temp', 'undo', 'commands', 'list.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => /Budget\.xlsx$/.test(x.file))
  check(list.length >= 5 && list.every((x) => fs.existsSync(x.backupFile)), '148: a copy of the version before is kept', list.length)
  const deck = await second('make the headings bigger', 'from pptx import Presentation\nfrom pptx.util import Pt\np = Presentation("Pitch.pptx")\nfor s in p.slides:\n    for r in s.shapes.title.text_frame.paragraphs[0].runs: r.font.size = Pt(40)\np.save("Pitch_updated.pptx")', 'from pptx import Presentation\np = Presentation()\nfor t in ["Our plan for spring", "What it costs us"]:\n    s = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = t; s.placeholders[1].text = "One line about " + t\np.save("Pitch.pptx")')
  check(deck.after === 'Pitch.pptx' && /^changed Pitch\.pptx/.test(deck.said), '148: the same for slides', [deck.after, deck.said, deck.stderr])
}
// Two files are what these want, or the file belongs to the person.
async function two() {
  for (const [ask, to] of [['make a copy of it with nicer colors', 'Budget_new.xlsx'], ['give me a second version with bold headers', 'Budget_v2.xlsx'], ['make it nicer and save it as Budget_final.xlsx', 'Budget_final.xlsx'], ['make it nicer but keep the original', 'Budget_formatted.xlsx'], ['make it look better', 'Budget_April.xlsx'], ['export it for my accountant', 'Budget_clean.xlsx']]) {
    const r = await second(ask, pretty(to))
    check(r.after.split(' ').length === 2 && r.after.includes(to) && /^created /.test(r.said), '148: both stay: ' + ask + ' > ' + to, [r.after, r.said])
  }
  const other = await second('make it look better', 'from openpyxl import Workbook\nwb = Workbook()\nws = wb.active\nfor r in [("Team", "Points"), ("North", 3), ("South", 5), ("West", 8)]: ws.append(r)\nwb.save("Budget_new.xlsx")')
  check(other.after === 'Budget.xlsx Budget_new.xlsx', '148: something else under such a name stays beside it', other.after)
  const both = await second('make it look better', pretty('Budget_v2.xlsx') + '\nwb.save("Budget.xlsx")')
  check(both.after === 'Budget.xlsx Budget_v2.xlsx', '148: a script that wrote both meant both', both.after)
  // The person's own file from before the chat.
  start(); await run(plan); await wait(60); await says('make my budget look better')
  const own = await run(pretty('Budget_formatted.xlsx'))
  check(there() === 'Budget.xlsx Budget_formatted.xlsx' && /^created /.test((own.fileChanges || []).join('')), '148: a file of the person is not touched', [there(), own.fileChanges])
}
// The totals of the summary were written over the amounts of the list, and nothing said so (issue 165).
async function covered() {
  start(); await says('make a budget'); await run('from openpyxl import Workbook\nw = Workbook(); s = w.active; s.title = "List"\nfor r in [("Item", "Amount"), ("Salary", 5400), ("Rent", 1950), ("Food", 420)]: s.append(r)\nq = w.create_sheet("Summary"); q.append(["Metric", "Value"]); q.append(["Total", "=SUM(List!B2:B4)"])\nw.save("Plan.xlsx")')
  const r = await run('from openpyxl import load_workbook\nw = load_workbook("Plan.xlsx"); s = w["List"]\ns["B3"] = "=SUM(List!B2:B4)"\nw.save("Plan.xlsx")')
  check(/^changed Plan\.xlsx[^]*OVERWRITTEN amounts[^]*on "List" B3 was 1950\. Put these numbers back/.test((r.fileChanges || []).join('')), '165: the lost amount is named with its number', [r.fileChanges, r.stderr])
}
// "0.00" shows no currency, also when another sheet still has one.
async function signs() {
  const { defects } = app('defects.cjs'), ask = 'can you make it look better with proper currency formatting', plain = 'for c in [c for row in wb.worksheets[0].iter_rows(min_row=2) for c in row]: c.number_format = "0.00"'
  const look = (f, asked) => defects(path.join(dir, f), { fresh: true, asked, folder: dir, twin: '' }).filter((s) => /without a currency format/.test(s))
  let r = await second(ask, pretty('Budget.xlsx', 'Budget.xlsx', plain))
  check(look('Budget.xlsx', ask).length === 1 && /on the sheet "Budget"/.test(look('Budget.xlsx', ask)[0]), '148: a sheet that lost the sign is named', [look('Budget.xlsx', ask), r.stderr])
  check(!look('Budget.xlsx', 'can you make it look better').length, '148: nobody asked for a currency')
  await second(ask, pretty('Budget.xlsx'))
  check(!look('Budget.xlsx', ask).length, '148: the sign is there', look('Budget.xlsx', ask))
  await run('from openpyxl import load_workbook\nwb = load_workbook("Budget.xlsx")\nws = wb.create_sheet("Team")\nfor x in [("Team", "Total"), ("North", 3), ("South", 5)]: ws.append(x)\nwb.save("Budget.xlsx")')
  check(!look('Budget.xlsx', ask).length, '148: a total of people is no money', look('Budget.xlsx', ask))
}
// Issue 171: "Update slide 3 with the payback". No condition of the loop held, the deck was saved as it was, and "changed" was believed.
async function idle() {
  const deck = 'from pptx import Presentation\np = Presentation()\nfor t in ["SunGrid", "Problem", "Unit economics"]:\n    s = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = t; s.placeholders[1].text = "Payback is open"\np.save("Pitch.pptx")'
  const open = 'from pptx import Presentation\np = Presentation("Pitch.pptx")\ns = p.slides[2]\n', save = '\np.save("Pitch.pptx")'
  const nothing = /^saved [\w.]+, but NOTHING in it is different from before this script/, now = async (code, first, ask = 'update slide 3 with the unit economics (4.2-year payback)') => { const r = await second(ask, code, first); return r.exitCode ? 'ERROR ' + r.stderr : r.said }
  let said = await now(open + 'for x in s.placeholders:\n    if x.placeholder_format.type == "BODY" and "old" in x.text: x.text = "4.2-year payback"' + save, deck)
  check(nothing.test(said) && /3 Unit economics/.test(said) && !/changed Pitch/.test(said), '171: a deck that was saved as it was is not changed', said)
  for (const [what, line] of Object.entries({ text: 's.placeholders[1].text = "4.2-year payback"', look: 's.shapes.title.text_frame.paragraphs[0].runs[0].font.bold = True', notes: 's.notes_slide.notes_text_frame.text = "4.2 years"', title: 'p.core_properties.title = "SunGrid 2027"' }))
    check(/^changed Pitch\.pptx/.test(said = await now(open + line + save, deck)), '171: a change is a change: ' + what, said)
  said = await now(open + 'for x in s.placeholders:\n    if x.type.name == "TITLE": x.text = "Payback"' + save, deck)
  check(/The boxes of this slide: placeholder 0 \(TITLE\): "Unit economics"; placeholder 1 \(OBJECT\): "Payback is open"\. Use slide\.shapes\.title\.text and slide\.placeholders\[1\]\.text_frame, or change single lines with the tool edit/.test(said), '171: a wrong guess gets the real boxes', said)
  const word = 'from docx import Document\nd = Document(); d.add_heading("Offer"); d.add_paragraph("Price: 900 euros"); d.save("Offer.docx")'
  const swap = (a, b) => 'from docx import Document\nd = Document("Offer.docx")\nfor p in d.paragraphs:\n    if "' + a + '" in p.text: p.text = p.text.replace("' + a + '", "' + b + '")\nd.save("Offer.docx")'
  check(nothing.test(said = await now(swap('800', '950'), word, 'change the price to 950')), '171: the same for a Word file', said)
  check(/^changed Offer\.docx/.test(said = await now(swap('900', '950'), word, 'change the price to 950')), '171: and a new price is one', said)
  check(nothing.test(said = await now('from openpyxl import load_workbook\nwb = load_workbook("Budget.xlsx")\nfor r in wb.worksheets[0].iter_rows():\n    for c in r:\n        if c.value == "Holidays": c.value = "Travel"\nwb.save("Budget.xlsx")', plan, 'rename Holidays to Travel')), '171: and for a workbook', said)
  check(nothing.test(said = await now('t = open("a.csv").read().replace("Oslo", "Bergen")\nopen("a.csv", "w").write(t)', 'open("a.csv", "w").write("Town,Sum\\nParis,3\\n")', 'replace Oslo with Bergen')), '171: and for a plain file', said)
  check(/^changed a\.csv/.test(said = await now('t = open("a.csv").read().replace("Paris", "Bergen")\nopen("a.csv", "w").write(t)', 'open("a.csv", "w").write("Town,Sum\\nParis,3\\n")', 'replace Paris with Bergen')), '171: where the words stood it is changed', said)
  check(/^created /.test(said = await now('open("b.csv", "w").write("x")', 'open("a.csv", "w").write("x")', 'make b.csv')), '171: a new file is new', said)
}
// Issue 171: the value that the change is about stands nowhere in the file.
async function stated() {
  const { defects } = app('defects.cjs'), look = (f, asked) => defects(path.join(dir, f), { fresh: true, asked, folder: dir, twin: '' }).filter((s) => /nowhere, although the request gives/.test(s)).join()
  start(); await run('from pptx import Presentation\np = Presentation()\ns = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = "Our Solution"; t = s.placeholders[1].text_frame; t.text = "$150k per microgrid in 2 years"; r = t.add_paragraph(); r.add_run().text = "18,"; r.add_run().text = "500 homes"\np.save("Pitch.pptx")\nfrom docx import Document\nd = Document(); d.add_paragraph("The price is 900 euros"); d.save("Offer.docx")')
  check(/^says "4\.2-year payback" nowhere, .*tool edit/.test(look('Pitch.pptx', 'Update slide 3 in place with unit economics (4.2-year payback).')), '171: the payback is not in the deck', look('Pitch.pptx', 'Update slide 3 in place with unit economics (4.2-year payback).'))
  for (const ask of ['add a slide with the price of $49 per month', 'change the price from $30 to $45', 'replace 4.2 with 5.1', 'Put the 35% discount on slide 1']) check(look('Pitch.pptx', ask), '171: the same in other words: ' + ask)
  for (const ask of ['update slide 1 with the cost of $150,000 for each', 'add a slide for $18,500', 'make the title 20% bigger and add a border', 'set the line spacing to 1.5', 'update section 3.2 with our address', 'remove the 4.5% fee and add a table', 'raise all prices by 10% and update the deck', 'update the budget sheet with $49 and the deck', 'add a row for $75 to budget.xlsx', 'change the letter to 950 euros', 'What does 4.2 mean?']) check(!look('Pitch.pptx', ask), '171: nothing is missing: ' + ask, look('Pitch.pptx', ask))
  check(/950 euros/.test(look('Offer.docx', 'change the price to 950 euros')) && !look('Offer.docx', 'change the price to 900 euros') && !look('Offer.docx', 'put the $49 on slide 2'), '171: the same for a Word file', look('Offer.docx', 'change the price to 950 euros'))
}
// Issue 171: the edit for slide 3 held the old words twice. It was refused with "the file already holds this text", and "slide 3 already contains the
// unit economics" stood in the answer.
async function vain() {
  process.env.FINALCOMMAND_KEY = 'x' // Without it the gate lets everything through.
  const { gate } = app('file-access.cjs'), { annotate } = app('step-notes.cjs'), final = app('final-check.cjs'), ask = 'Update slide 3 in place with unit economics (4.2-year payback).'
  const make = 'from pptx import Presentation\np = Presentation()\nfor t, b in [("Solar", "For the street"), ("Problem", "Power is dear"), ("Our Solution", "Panels on every roof")]:\n    s = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = t; s.placeholders[1].text = b\np.save("Pitch.pptx")\nfrom docx import Document\nd = Document(); d.add_paragraph("The price is 900 euros"); d.save("Offer.docx")\nopen("page.html", "w").write("<p>From $30</p>")'
  const send = (file, from, to) => gate({ get: () => ({ current: () => 'full-files' }) }, { name: 'edit', arguments: { file_path: file, old_string: from, new_string: to }, agent: { session: { id: chat, header: { cwd: dir, createdAt: Date.now() } } } }, { kind: 'allow' })
  // The whole way: the request, the refused edit, and what the model and the person read afterwards.
  const way = async (asked, file, words, answer) => {
    start(); await run(make); await wait(60); await says(asked)
    const turn = { at: Date.now() }, no = send(file, words, words)
    const messages = [{ role: 'user', content: asked }, { role: 'assistant', content: '', tool_calls: [{ id: 'e1', function: { name: 'edit', arguments: JSON.stringify({ file_path: file, old_string: words, new_string: words }) } }] }, { role: 'tool', tool_call_id: 'e1', content: 'Error: ' + no.reason }]
    annotate(messages, turn, dir)
    return { no: no.reason, asks: final.question(messages, dir, turn, answer), says: final.notice(messages, dir, answer, turn) }
  }
  let r = await way(ask, 'Pitch.pptx', 'Panels on every roof', 'Done, slide 3 already contains the unit economics (4.2-year payback).')
  check(/The change of the request is not made yet: Pitch\.pptx says "4\.2-year payback" nowhere.*old_string "Panels on every roof".*4\.2-year payback".*Send that edit now/.test(r.no) && !/already holds|end here/.test(r.no), '171: the refusal says what is missing', r.no)
  check(/Pitch\.pptx says "4\.2-year payback" nowhere/.test(r.asks), '171: the model has to do it before it ends', r.asks)
  check(/still open:\*\* Pitch\.pptx says "4\.2-year payback" nowhere/.test(r.says), '171: the person reads that it is not there', r.says)
  check(/the new text was the same as the old one/.test(r.says) && !/old_string/.test(r.says), '171: in words for a person', r.says)
  for (const [asked, file, words] of [['change the price to 950 euros', 'Offer.docx', 'The price is 900 euros'], ['change the price to $45', 'page.html', '<p>From $30</p>']]) {
    r = await way(asked, file, words, 'Done, the price is right.')
    check(/not made yet/.test(r.no) && /nowhere/.test(r.asks) && /still open/.test(r.says), '171: the same in ' + file, r)
  }
  // The value is there, or the request gives none: then nothing is missing.
  for (const [asked, file, words] of [['change the price to 900 euros', 'Offer.docx', 'The price is 900 euros'], ['make the text of slide 3 friendlier', 'Pitch.pptx', 'Panels on every roof'], ['make the title 20% bigger', 'Pitch.pptx', 'Our Solution']]) {
    r = await way(asked, file, words, 'It is right as it is.')
    check(/the file already holds this text/.test(r.no) && !/nowhere/.test(r.asks + r.says), '171: nothing is missing: ' + asked, r)
  }
  // A second edit that works ends it.
  start(); await run(make); await wait(60); await says(ask)
  const turn = { at: Date.now(), vain: new Map([[path.join(dir, 'Pitch.pptx'), ask]]) }
  await run('from pptx import Presentation\np = Presentation("Pitch.pptx")\np.slides[2].placeholders[1].text = "4.2-year payback"\np.save("Pitch.pptx")')
  check(!final.still(ask, dir, turn, 'Slide 3 has the 4.2-year payback now.'), '171: done is done', final.still(ask, dir, turn, 'Done.'))
}
// Issue 171: a good resume was made anew by a second script that lost nearly all of it, and "all words intact" stood in the answer.
async function thinned() {
  const full = 'from docx import Document\nd = Document(); d.add_heading("Resume")\nfor t in ["8 years in operations at Northwind", "Led the warehouse move for 40 people", "Cut the shipping cost by 18%", "Shift Supervisor at Cedar Logistics", "BBA from Texas State University"]: d.add_paragraph(t)\nd.save("Resume.docx")'
  const thin = 'from docx import Document\nd = Document()\nfor t in ["Resume", "Highlights", "Experience"]: d.add_heading(t)\nd.save("Resume.docx")', now = async (code, ask) => { const r = await second(ask, code, full); return r.exitCode ? 'ERROR ' + r.stderr : r.said }
  let said = await now(thin, 'make the resume look cleaner and check that no text gets cut off')
  check(/held 3\d words before this script and holds 3 now\. Gone: .*"led the warehouse move for 40 people".*shutil\.copyfile\(/i.test(said), '171: the loss is named with the way back', said)
  const back = /import shutil; shutil\.copyfile\(.*?\)(?=\))/.exec(said)?.[0], put = await run(back)
  check(!put.exitCode && /3\d words/.test((put.fileChanges || []).join()) && !/before this script/.test((put.fileChanges || []).join()), '171: and the way back works', [back, put.stderr, put.fileChanges])
  check(!/before this script/.test(said = await now(thin, 'shorten the resume to its headings')), '171: shorter was wanted', said)
  check(!/before this script/.test(said = await now(full.replace('Cut the', 'Lowered the').replace('d.add_heading("Resume")', 'd.add_heading("My resume")'), 'make it sound better')), '171: a few new words are no loss', said)
}
async function main() {
  for (const part of [same, two, signs, idle, stated, vain, thinned, covered]) await part().catch((e) => failed.push(part.name + ' crashed: ' + e.stack))
  assert.equal(failed.length, 0, '\n' + failed.join('\n'))
  console.log(`${count} checks passed.`)
}
main().catch((e) => { console.error(e.message); process.exitCode = 1 }).finally(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))
