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
async function main() {
  for (const part of [same, two, signs]) await part().catch((e) => failed.push(part.name + ' crashed: ' + e.stack))
  assert.equal(failed.length, 0, '\n' + failed.join('\n'))
  console.log(`${count} checks passed.`)
}
main().catch((e) => { console.error(e.message); process.exitCode = 1 }).finally(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))
