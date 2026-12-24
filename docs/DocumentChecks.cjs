'use strict'
// Documents and plans: what the tools write must be what they say they wrote.
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const python = path.join(root, 'runtime', 'python', 'python.exe')
let passed = 0
function check(ok, name) {
  if (!ok) throw Error('FAILED: ' + name)
  passed++
}
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-documents-'))
;(async () => {
try {
  const pro = (request) => JSON.parse(execFileSync(python, ['-B', path.join(root, 'runtime', 'python', 'fc_pro.py')], { input: JSON.stringify(request), encoding: 'utf8' }))
  const at = (name) => path.join(folder, name)
  execFileSync(python, ['-c', `
import sys, docx, openpyxl
d = docx.Document(); d.add_heading('Proposal', 1); d.add_paragraph('Payment is due in 45 days.'); d.save(sys.argv[1])
w = openpyxl.Workbook(); w.active.append(['a', 1]); w.save(sys.argv[2])
`, at('in.docx'), at('in.xlsx')])
  const made = pro({ action: 'convert_doc', file: at('in.docx'), outputPath: at('out.pdf') })
  const read = pro({ action: 'extract_doc', file: at('out.pdf') })
  check(made.converted && made.pages === 1 && read.totalPages === 1 && read.pages[0].text.includes('Payment is due in 45 days.'), 'A Word file becomes a readable PDF')
  const refused = pro({ action: 'convert_doc', file: at('in.xlsx'), outputPath: at('table.docx') })
  check(refused.error?.includes('Nothing was written') && !fs.existsSync(at('table.docx')) && pro({ action: 'convert_doc', file: at('in.xlsx'), outputPath: at('table.pdf') }).converted, 'A file that cannot be converted is refused, not turned into nonsense')
  fs.writeFileSync(at('note.md'), '# Title\nBody text\n')
  check(pro({ action: 'convert_doc', file: at('note.md'), outputPath: at('note.pdf') }).converted, 'Markdown still becomes a PDF')

  // Long documents: nothing may be left out without saying so, and every page has to be within reach.
  const { planTracker, docAnalytics } = require('../app/pro-workbench.cjs')
  const home = process.env.DSH_HOME
  process.env.DSH_HOME = path.join(folder, 'home')
  execFileSync(python, ['-c', `
import sys, docx
from fpdf import FPDF
from PIL import Image, ImageDraw, ImageFont
p = FPDF(); p.set_font('Helvetica', size=11)
for i in range(1, 121):
    p.add_page(); p.multi_cell(0, 6, f'Report {i}. ' + 'Nothing special happened on this day in the town. ' * 45 + (f'The key of locker {i} is K-{i * 37}.' if i % 40 == 0 else ''))
p.output(sys.argv[1])
im = Image.new('RGB', (1000, 500), 'white'); ImageDraw.Draw(im).text((60, 80), 'Total due: 1,244.50 dollars', fill='black', font=ImageFont.truetype('arial.ttf', 40)); im.save(sys.argv[2]); im.save(sys.argv[3])
d = docx.Document(); d.add_heading('Terms', 1)
for i in range(900): d.add_paragraph(f'Clause {i} is about the use of the building and its garden.')
t = d.add_table(rows=1, cols=2); t.rows[0].cells[0].text = 'Rent'; t.rows[0].cells[1].text = '1,900'; d.save(sys.argv[4])
`, at('long.pdf'), at('scan.pdf'), at('scan.png'), at('long.docx')])
  const doc = async (file, more = {}) => { const r = await docAnalytics({ action: 'extract_doc', file: at(file), ...more }, folder); return r.document || r.error }
  const long = await doc('long.pdf')
  check(/120 pages/.test(long) && /too long for one look/.test(long) && /page 120: Report 120/.test(long) && long.length < 24000, 'A long PDF says how long it is and shows what every page starts with')
  const text = /: ([A-Z]:.*\.txt)$/m.exec(long)?.[1]
  check(text && fs.readFileSync(text, 'utf8').includes('K-4440'), 'Its whole text is saved for a script')
  for (const [dir, word] of [['case 1', 'alpha'], ['case 2', 'bravo']]) { fs.mkdirSync(at(dir)); fs.writeFileSync(at(dir + '/mail.eml'), 'From: a@example.org\nSubject: x\n\n' + (word + ' line\n').repeat(3000)) }
  const [one, two] = [await doc('case 1/mail.eml'), await doc('case 2/mail.eml')].map((said) => / ([A-Z]:.*mail\.eml.*\.txt)$/m.exec(said)?.[1])
  check(one && two && one !== two && fs.readFileSync(one, 'utf8').includes('alpha') && fs.readFileSync(two, 'utf8').includes('bravo'), 'Two long files with the same name keep their own text copies')
  const keys = await doc('long.pdf', { find: 'key of locker, elephants' })
  check(['page 40: The key of locker 40 is K-1480.', 'page 80', 'page 120: The key of locker 120 is K-4440.', '"elephants": not found'].every((x) => keys.includes(x)), 'A search reaches the last page and says what is not there')
  check(/K-2960/.test(await doc('long.pdf', { pages: '79-80' })) && /from 1 to 120/.test(await doc('long.pdf', { pages: '130' })), 'Pages can be chosen')
  check(/1,244\.50/.test(await doc('scan.pdf')) && /1,244\.50/.test(await doc('scan.png')), 'A scanned page and a picture are read')
  const word = await doc('long.docx', { find: 'Clause 899, Rent' })
  check(/Clause 899 is about/.test(word) && /Rent \| 1,900/.test(word), 'The end of a long Word file and its tables are read')
  if (home === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = home
  const { readable } = require('../app/readable.cjs')
  const flat = readable(JSON.stringify({ total: 3, pages: Array.from({ length: 40 }, (_, i) => ({ page: i + 1, text: 'First line\nSecond line ' + i + ' of the text. '.repeat(9) })) }))
  check(flat.split('\n').length > 80 && flat.includes('Second line 39') && Math.max(...flat.split('\n').map((l) => l.length)) <= 1500, 'A result in one endless line gets real lines')
  const odd = 'x'.repeat(9000) + ' end'
  check(readable(odd).replaceAll('\n', '') === odd && readable('short {"a":1}') === 'short {"a":1}', 'Breaking lines loses nothing, and short results stay as they are')

  const plan = (args) => planTracker(args, at('plans.db'))
  plan({ op: 'create', plan: 'Move', goal: 'Office', steps: ['Pack'] })
  const born = plan({ op: 'summary', plan: 'Move' }).created_at
  check(plan({ op: 'add_step', plan: 'Move', title: 'Unpack' }).seq === 2 && plan({ op: 'add_step', plan: 'Mvoe', title: 'x' }).error, 'A step is added to its own plan only')
  plan({ op: 'create', plan: 'Move', goal: 'New office' })
  const now = plan({ op: 'summary', plan: 'Move' })
  check(now.created_at === born && now.goal === 'New office' && now.total === 2, 'Creating a plan again keeps its date and steps')
  const source = fs.readFileSync(path.join(root, 'app', 'work-connectors.cjs'), 'utf8')
  check(/title: string\('Step title for plan_tracker add_step/.test(source), 'The model can name a new step')
  planTracker({ op: 'list' }, ':memory:')
  console.log(`${passed} document checks passed.`)
} finally {
  try { fs.rmSync(folder, { recursive: true, force: true }) } catch {}
}
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
