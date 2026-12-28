'use strict'
// Issue 171: a resume that was to be made from notes was about somebody else, since the notes were never opened.
// Issue 153: a brief for Word was written as an Excel file under a Word name.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-source-text-')))
process.env.DSH_HOME = path.join(home, 'home')
const { foreign, dropped } = require('../app/source-text.cjs'), { defects } = require('../app/defects.cjs'), { docAnalytics } = require('../app/pro-workbench.cjs')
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
  // The first resume was right. The second script cut the notes apart, and nothing but the headings was left.
  const turn = 'Turn cv_notes.txt into a clean Word resume and also export a 1-page PDF checking that no text overlaps or gets cut off.', word = require('../app/local-tools.cjs')
  const thin = put('Thin.md', '# Priya Raman\n\nLeeds, UK\n\n## Highlights\n\n## Experience\n\n## Education\n'), fresh = { asked: turn, fresh: true, folder: home }
  check(/^leaves out 5 of the 7 lines of cv_notes\.txt: .*"Payroll Lead, Harwick Foods, 2020 to 2026"/.test(dropped(thin, turn, home)), 'the lines that got lost are named', dropped(thin, turn, home))
  check(defects(thin, fresh).some((s) => /leaves out/.test(s)) && !defects(good, fresh).length, 'the look at each new file uses it, too', [defects(thin, fresh), defects(good, fresh)])
  const other = put('Other words.md', '# Priya Raman\n\nLeeds\n\nLed the change to another payroll system for 900 staff. Worked 6 years for Harwick.\n\nLead at Harwick from 2020 until 2026, Clerk at Dunmore from 2017 until 2020, degree from Sheffield Hallam in 2016.\n')
  check(!dropped(other, turn, home), 'the same facts in other words are there', dropped(other, turn, home))
  for (const ask of ['Turn cv_notes.txt into a short summary in Word', 'Convert cv_notes.txt into a Word file with only the highlights', 'Turn cv_notes.txt into a 3 slide deck', 'Make cv_notes.txt into a Word file without the experience', 'Read cv_notes.txt and tell me what is in it']) check(!dropped(thin, ask, home), 'less is wanted: ' + ask, dropped(thin, ask, home))
  // The same in a PDF, whose words have to be read first, and the address that was lost on the way.
  const page = async (name, lines) => { const r = await word.runPython({ code: 'from fpdf import FPDF\np = FPDF(); p.add_page(); p.set_font("helvetica", size=11)\nfor l in ' + JSON.stringify(lines) + ':\n    p.cell(0, 7, l, new_x="LMARGIN", new_y="NEXT")\np.output(r"' + at(name) + '")', cwd: home }); if (r.exitCode) throw Error(r.stderr); return dropped(at(name), turn, home) }
  const kept = NOTES.trim().split('\n'), less = await page('thin.pdf', ['Priya Raman', 'Leeds, UK', 'Experience', 'Education', 'Skills'])
  check(/^leaves out 5 of the 7 lines of cv_notes\.txt[^]*doc_analytics convert_doc to thin\.pdf/.test(less), 'the lines that a PDF left out are named', less)
  check(!(await page('whole.pdf', kept)), 'a PDF with all of them is left alone')
  put('cv_mail.txt', NOTES + 'Email: priya.raman@example.org\n'); fs.utimesSync(at('cv_mail.txt'), new Date('2026-01-01'), new Date('2026-01-01'))
  const mail = turn.replace('cv_notes', 'cv_mail'), bare = put('Bare.md', TRUE), whole = put('Whole.md', TRUE + '\n\npriya.raman@example.org\n')
  check(/^leaves out priya\.raman@example\.org, which stands in cv_mail\.txt/.test(dropped(bare, mail, home)) && !dropped(whole, mail, home), 'a resume without the address is not complete', dropped(bare, mail, home))
  // Headings with nothing under them, in a real Word file.
  const doc = async (name, code) => { const r = await word.runPython({ code: 'from docx import Document\nd = Document()\n' + code + '\nd.save(r"' + at(name) + '")', cwd: home }); if (r.exitCode) throw Error(r.stderr); return defects(at(name), { asked: 'write the report as a Word file', fresh: true, folder: home }).filter((s) => /nothing under/.test(s)).join() }
  check(/^has nothing under the headings "Work", "School"\. /.test(await doc('a.docx', 'd.add_heading("Priya Raman", 0)\nd.add_paragraph("Leeds")\nfor h in ["Work", "School"]: d.add_heading(h, 1)')), 'empty headings are named')
  check(!(await doc('b.docx', 'd.add_heading("Work", 1)\nd.add_heading("Harwick", 2)\nd.add_paragraph("Payroll")\nd.add_heading("Figures", 1)\nd.add_table(2, 2)\nd.add_heading("Open", 1)')), 'a heading with others below it, a table and a single empty one are no fault')
  const plain = ['Name: Priya Raman', 'Leeds, UK', 'Work:', 'Payroll Lead, 2020 to 2026', 'Payroll Clerk, 2017 to 2020', 'Skills: Excel'].map((l) => 'd.add_paragraph("' + l + '")').join('\n')
  await doc('plain.docx', plain); await doc('styled.docx', 'd.add_heading("Priya Raman", 0)\n' + plain)
  const nice = (f, asked) => defects(at(f), { asked, part: asked, fresh: true, folder: home }).some((s) => /only plain lines/.test(s))
  check(nice('plain.docx', 'write me a clean Word resume') && !nice('styled.docx', 'write me a clean Word resume') && !nice('plain.docx', 'type this letter into a Word file'), 'plain lines are no clean resume, and a letter may be plain')
  // 190: four lines of notes, copied into a Word file as they are.
  const four = ['Parties: Harbor Labs and Crestline Partners', 'Term: 3 years', 'Governing Law: Delaware', 'Return of materials: within 15 business days'].map((l) => 'd.add_paragraph("' + l + '")')
  await doc('memo.docx', four.join('\n')); await doc('titled.docx', 'd.add_heading("NDA key terms", 0)\n' + four.join('\n')); await doc('bold.docx', 'd.add_paragraph().add_run("NDA key terms").bold = True\n' + four.join('\n')); await doc('two.docx', four.slice(0, 2).join('\n'))
  const ask = 'turn these notes into a clean short Word memo summarizing the NDA key terms'
  check(nice('memo.docx', ask) && !nice('titled.docx', ask) && !nice('bold.docx', ask) && !nice('two.docx', ask), '190: a memo of four plain lines is no clean memo, one with a title is')
  await doc('flow.docx', [1, 2, 3].map((n) => `d.add_paragraph("${'The two firms have agreed on the terms of the contract and will sign it soon. '.repeat(3)}${n}")`).join('\n')); await doc('middle.docx', 'from docx.enum.text import WD_ALIGN_PARAGRAPH\nd.add_paragraph("NDA key terms").alignment = WD_ALIGN_PARAGRAPH.CENTER\n' + four.join('\n'))
  check(!nice('flow.docx', 'write a professional summary of the contract') && !nice('middle.docx', ask), '190: flowing text and a title in the middle are no plain list')
  for (const other of ['write a professional summary in three paragraphs, no headings', 'turn the report into clean plain text without formatting']) check(!nice('memo.docx', other), '190: the person wants it like that: ' + other)
  for (const other of ['turn these notes into a short Word memo', 'write a clean short letter to Crestline about the NDA', 'write a professional letter with a summary of the NDA', 'type these four lines into a clean Word file']) check(!nice('memo.docx', other), '190: nothing is said about four plain lines after: ' + other)
  check(!defects(at('a.docx'), { asked: 'make a Word outline with headings only', fresh: true, folder: home }).length && !defects(at('a.docx'), { asked: 'write the report', folder: home }).length, 'an outline and an older file are left alone')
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
