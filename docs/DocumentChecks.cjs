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
  check(made.converted && made.note && read.totalPages === 1 && read.pages[0].text.includes('Payment is due in 45 days.'), 'A Word file becomes a readable PDF')
  const refused = pro({ action: 'convert_doc', file: at('in.xlsx'), outputPath: at('table.pdf') })
  check(refused.error?.includes('Nothing was written') && !fs.existsSync(at('table.pdf')), 'A file that cannot be converted is refused, not turned into nonsense')
  fs.writeFileSync(at('note.md'), '# Title\nBody text\n')
  check(pro({ action: 'convert_doc', file: at('note.md'), outputPath: at('note.pdf') }).converted, 'Markdown still becomes a PDF')

  const { planTracker } = require('../app/pro-workbench.cjs')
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
