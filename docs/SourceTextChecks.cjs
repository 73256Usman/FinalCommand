'use strict'
// Issue 171: a resume that was to be made from notes was about somebody else, since the notes were never opened.
// Issue 153: a brief for Word was written as an Excel file under a Word name.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-source-text-')))
process.env.DSH_HOME = path.join(home, 'home')
const { foreign } = require('../app/source-text.cjs'), { defects } = require('../app/defects.cjs'), { docAnalytics } = require('../app/pro-workbench.cjs')
let n = 0
const check = (ok, what, got) => { if (!ok) { console.error('FAIL ' + what, got === undefined ? '' : '\n' + JSON.stringify(got)); process.exitCode = 1; return } n++; console.log('PASS ' + what) }
const at = (f) => path.join(home, f), put = (f, text) => (fs.writeFileSync(at(f), text), at(f))
const NOTES = 'Name: Priya Raman\nLocation: Leeds, UK\nHighlights:\n- 6 years in payroll at Harwick Foods\n- Moved 900 people to a new system\nExperience:\nPayroll Lead, Harwick Foods, 2020 to 2026\nPayroll Clerk, Dunmore Council, 2017 to 2020\nEducation: BSc, Sheffield Hallam University, 2016\n'
const OTHER = '# Sam Miller\n\n## Software Engineer\n\nResults driven engineer with five years of experience in web applications.\n\n## Experience\n\n### Senior Engineer, TechCorp, 2021 to today\n\n- Moved a large program to small services.\n- Taught new people.\n\n## Education\n\nBachelor of Computer Science\n'
const TRUE = '# Priya Raman\n\nLeeds, UK\n\n## Profile\n\nPayroll professional with 6 years at Harwick Foods who moved 900 people to a new system.\n\n## Experience\n\n**Payroll Lead, Harwick Foods** 2020 to 2026\n\n**Payroll Clerk, Dunmore Council** 2017 to 2020\n\n## Education\n\nBSc, Sheffield Hallam University, 2016\n'
async function main() {
  put('cv_notes.txt', NOTES)
  await new Promise((r) => setTimeout(r, 40))
  const bad = put('Resume.md', OTHER), good = put('Curriculum.md', TRUE)
  for (const ask of ['Turn cv_notes.txt into a clean Word resume and export a PDF too.', 'make cv_notes.txt into a proper resume', 'Can you polish cv_notes.txt and save it as Resume.docx?', 'Convert cv_notes.txt to a professional Word document']) {
    check(/holds next to nothing of cv_notes\.txt.*Priya.*made up/s.test(foreign(bad, ask, home)), 'a resume about somebody else is seen: ' + ask, foreign(bad, ask, home))
    check(foreign(good, ask, home) === '', 'and the right one is left alone', foreign(good, ask, home))
  }
  const said = foreign(bad, 'Turn cv_notes.txt into a clean Word resume.', home)
  check(said.includes('Dunmore Council, 2017 to 2020') && /add no fact/.test(said), 'the text itself comes with it, so that no further look is needed', said)
  const given = { asked: 'Turn cv_notes.txt into a clean Word resume.', fresh: true, folder: home }
  check(defects(bad, given).some((s) => s.includes('next to nothing')) && !defects(good, given).length, 'the look at each new file uses it', [defects(bad, given), defects(good, given)])
  check(!defects(bad, { ...given, fresh: false }).some((s) => s.includes('next to nothing')), 'a file that was there before the request is not judged')
  // What does not have to hold the words of the text.
  for (const ask of ['Translate cv_notes.txt into German and save it as Resume.md', 'Read cv_notes.txt and write a reply to it as a Word file', 'Make a similar resume like the one in cv_notes.txt for a software engineer', 'Create a blank resume template from cv_notes.txt', 'Tidy cv_notes.txt, and then write a poem about spring to Resume.md', 'Write a resume for a software engineer called Sam Miller', 'Follow the rules in cv_notes.txt and write a resume in Word'])
    check(foreign(bad, ask, home) === '', 'left alone: ' + ask, foreign(bad, ask, home))
  put('short.txt', 'buy milk\ncall Anna\npay the rent\n')
  check(foreign(bad, 'Turn short.txt into a Word document', home) === '', 'a list without names says too little to judge by')

  // A short text comes with the note about its missing design. Whoever writes it better then knows what to write.
  put('plain.txt', 'We met Carla Benson on 3 May.\nShe wants 40 chairs in June.\nThe price is 2,100 euros.\n')
  const list = await docAnalytics({ action: 'convert_doc', file: 'plain.txt', outputPath: 'list.docx' }, home)
  check(/without headings/.test(list.note) && /add nothing: .*Carla Benson.*2,100 euros/s.test(list.note), 'the note about the plain look holds the text', list)
  put('long.txt', 'We met Carla Benson on 3 May and talked about chairs.\n'.repeat(120))
  const long = await docAnalytics({ action: 'convert_doc', file: 'long.txt', outputPath: 'long.docx' }, home)
  check(/Read long\.txt first/.test(long.note) && long.note.length < 900, 'a long text is not repeated there', long)

  // Excel under another name.
  const sheets = [{ name: 'Phases', headers: ['Phase', 'Vans'], rows: [['Pilot', 6], ['Rollout', 24]] }]
  for (const [name, way] of [['Brief.docx', /convert_doc/], ['Brief.pdf', /convert_doc/], ['Brief.pptx', /build_slides/], ['Brief.md', /use write/]]) {
    const r = await docAnalytics({ action: 'build_spreadsheet', outputPath: name, sheets }, home)
    check(way.test(r.error || '') && !fs.existsSync(at(name)), `a workbook is not written as ${name}, and the way that works is named`, r)
  }
  const book = await docAnalytics({ action: 'build_spreadsheet', outputPath: 'Brief.xlsx', sheets }, home)
  check(book.created && fs.existsSync(at('Brief.xlsx')), 'a workbook under its own name is written', book)
  console.log(`${n} checks passed.`)
}
main().catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => { try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }) } catch {} })
