'use strict'
// The read tool and the text search on mails, OpenDocument files, e-books, rich text, archives and databases.
// Every file is made here the way real programs write it, encodings included.
const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { execFileSync } = require('node:child_process')
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-kinds-')))
process.env.DSH_HOME = path.join(home, 'home')
const docs = require('../app/document-search.cjs')
let n = 0
const pass = (name) => { n++; console.log('PASS ' + name) }
// 178: the words before the file say whether it is wanted. "Without macros", "explaining why" and "what is driving costs" behind it are only about its content.
{
  const { wanted } = require('../app/wanted-kind.cjs'), kinds = (s) => wanted(s).map((k) => k.ext[0]).sort().join(' ')
  for (const [ask, want] of [
    ['Build a clean Excel workbook without macros explaining why North went over budget.', '.xlsx'],
    ['Create a Word report detailing what is driving margin loss.', '.docx'],
    ['You are a film producer. Your task is writing a basic script (not a shooting script) for a 2 minute video. Deliver it as a Word document.', '.docx'],
    ['Prepare a PowerPoint presentation that explains why churn rose in Q3.', '.pptx'],
    ['Create an Excel file with no macros and no hidden sheets.', '.xlsx'],
    ['Deliverable: one workbook (.xlsx) with a tab per region.', '.xlsx'],
    ['You are an accountant. Review the ledger and find the errors.\nDeliverables:\n- A reconciliation workbook (.xlsx)\n- A memo to the CFO (.docx)', '.xlsx .docx'],
    ['Please submit your work as a PowerPoint deck. Do not exceed 10 slides.', '.pptx'],
    ['Write a Word document that tells new staff how to file expenses.', '.docx'],
    ['Create a PDF guide on how to change a tire.', '.pdf'],
    ['Make a spreadsheet of our costs, but do not include salaries.', '.xlsx'],
    ['The final output should be a single Word document (.docx) of two pages, without a cover page.', '.docx'],
    ['Draft a 1-page Word memo explaining what the new policy is and why it matters.', '.docx'],
    ['Create a slide deck, no more than 5 slides, that explains what our product is.', '.pptx'],
    ['Output format: Excel (.xlsx).', '.xlsx'],
    ['I need an Excel tracker that never shows negative stock.', '.xlsx'],
    ['You are a nurse manager at a mid-size hospital. Attached is the shift data. Assemble a two-page Word brief for the board that says what the data shows and why overtime doubled.', '.docx'],
    ['Your output will be an Excel workbook with three tabs: Summary, Data, Notes. Do not hardcode totals.', '.xlsx'],
    ['Using the attached price list, produce a PDF quote. Never go below the floor price.', '.pdf'],
    ['Please provide the results in an Excel file and explain the logic in a second tab.', '.xlsx'],
    ['What you need to hand in:\n1. Slide deck (.pptx), 8 slides\n2. Speaker notes (.docx)', '.pptx .docx'],
    ['Final deliverable - a PowerPoint presentation for the leadership team.', '.pptx'],
    ['Create a Word document listing every supplier without a signed contract.', '.docx'],
    ['We need a spreadsheet that shows which customers have not paid.', '.xlsx'],
    ['Build an Excel model that answers the question: should I rent or buy?', '.xlsx'],
    ['Write a podcast script of three minutes about bees and save it as a Word document.', '.docx'],
    ['Turn these notes into a presentation, but don\'t add pictures.', '.pptx'],
    ['Explain the changes in the budget, and then create a one page PDF that I can print.', '.pdf'],
    ['Make me a PDF checklist of what to do when the alarm goes off.', '.pdf'],
    ['I want an Excel sheet with formulas, not fixed values.', '.xlsx'],
    ['Create a CSV file of all open tickets, without the closed ones.', '.csv'],
    ['Prepare a presentation about why sleep matters.', '.pptx'],
    ['Compile the findings into a Word report; no need for a cover page.', '.docx'],
    ['Deliver a single .xlsx workbook. Explain any assumptions in a Notes tab.', '.xlsx'],
    ['Create a web page that explains how to sort waste.', '.html'],
    ['Produce a commercial lease summary as a Word file, never longer than two pages.', '.docx'],
    ['x '.repeat(3000) + '\nDeliverables:\n- One workbook (.xlsx)\n' + 'y '.repeat(3000), '.xlsx'],
  ]) assert.equal(kinds(ask), want.split(' ').sort().join(' '), ask.slice(0, 200))
  for (const ask of [
    'How do I make a spreadsheet without Excel?', 'Explain how to create a Word document.', 'Do not create a spreadsheet, just tell me the numbers.', "Don't make a Word file.", 'What is a pivot table in an Excel workbook?',
    'Should I use a spreadsheet or a Word document?', 'Tell me why my Excel file is slow.', 'Write a script that creates an Excel file.', 'Give me the answer here instead of a Word document.', 'Write a Python function that reads a workbook.',
    'No need for a spreadsheet.', 'Answer without making a file.', 'Can you explain what is in the attached report.docx?', 'Write an Excel formula that sums column B.', 'Never make a PDF.', 'Write a macro for my Excel workbook.', 'Why is the Word document broken?',
    'Read the workbook (.xlsx) and tell me the total.', 'Convert the deliverable to plain text in the chat, not to a Word document.', 'What would a good PowerPoint look like?',
    'How can I turn a Word document into a PDF without Adobe?', 'What would you put in a presentation about bees?', "I don't want a spreadsheet, a short table here is enough.", 'Is it possible to create a PDF from a web page?', 'Write a PowerShell script that exports the user list to a CSV file.',
    'My boss will send a Word document tomorrow, what should I check first?', 'Tell me how to build a pivot table in an Excel workbook.', 'Please review the attached presentation and tell me what is unclear.', 'The client provided a PDF report. Summarize it in three lines.', 'Give me three ideas for a presentation on sleep.',
    'Write a regex that finds dates in a CSV file.', 'They gave us an Excel file with 300 rows. How many are overdue?', 'Just answer in the chat, do not create a Word document or a PDF.', 'Why does my spreadsheet show #REF!?', 'Write a function to parse a CSV file.',
    'Instead of a presentation, write me a short speech right here.', 'Describe how to export a chart to a PowerPoint slide.', 'Which is better for a budget, an Excel sheet or a notebook?', 'Output: only the number, nothing else.', 'I can provide an Excel file if you need one. What do you need from me?',
    'Our teacher said we must submit a Word document. What font should I use?', 'Do you need an Excel file or is a list enough?', 'I made a presentation. Rate the title "Growth".',
  ]) assert.equal(kinds(ask), '', ask)
  pass('A file that is asked for is recognised whatever its content is about, and a question about files is none')
}
// 420: a long brief with its lessons or its handbook pasted below it. The order stands after the first 1,000 characters, and nobody read it there. What
// the material says about files is no order, and a file that nobody asked for is worse than one that was missed.
const story = (n) => Array.from({ length: n }, (_, i) => `The ${['first', 'second', 'third', 'fourth'][i % 4]} hub moved ${120 + i} pallets in that week, and the crew wrote down what broke, who repaired it and how long the line stood still.`).join(' ')
const brief = (own, middle, end = '') => `${own}\n\nAbout this\n${story(12)}\n\n${middle}\n\n${story(24)}${end && '\n\n' + end}`
const ASTRONOMY = brief('I have to do a project. About this Project', 'After the measurements write a report with the calculated diameters.\nInclude photos or charts to show your work and calculations from your experiment.\nFormatting\nPlease write your project in MLA format and submit it as a Word/PDF file.\n\nGrading\nThe rubric looks at the charts.\nUse the rubric to self-assess your work THESE ARE THE LESSONS THAT CAN HELP 1. The Celestial Sphere\nCreate a PowerPoint presentation of the sky.')
{
  const { wanted, note, list } = require('../app/wanted-kind.cjs'), { paper } = require('../app/sheet-charts.cjs'), long = require('../app/long-brief.cjs'), kinds = (s) => wanted(s).map((k) => k.ext[0]).sort().join(' ')
  for (const [want, own, middle] of [
    ['.xlsx', 'hey i have to turn in our vendor evaluation before 4pm and im pasting the whole brief plus the handbook below.', 'Deliverable & Formatting Requirements\nPlease calculate every score, check the budget, and save the complete matrix as an Excel workbook (.xlsx) with live formulas.\n\nAPPENDIX: HANDBOOK EXCERPTS (REFERENCE MATERIAL)\nSave every claim as a PDF file.'],
    ['.pptx', 'hey pasting our whole Slack thread from this morning, can you pull everything together for Friday board review?', '[09:18] Alex (CFO): The margin is a yellow flag.\n[09:22] Priya (VP Finance): Before Friday board meeting, build a clean 5-slide PowerPoint deck (.pptx) covering the results.\n[09:26] Sam: Send me the numbers as an Excel file please.'],
    ['.pdf', 'i need help finishing my lab report tonight, heres the full assignment', 'Include a clean bar chart with error bars, and submit the complete lab report as a formatted PDF file (.pdf).\n\nPASTED COURSE READINGS (CHAPTERS 6.1 - 6.3)\nWrite your notes as a Word document.'],
    ['.pdf', 'need help with my lab report tonight', 'Submission\nWhen you are done, save your work as a PDF file and upload it.'],
    ['.pdf', 'here is my assignment, can you do it for me', 'The report must be submitted as a PDF file.'],
    ['.pptx', 'here is my assignment, can you do it for me', 'Students must create a PowerPoint presentation with at least eight slides.'],
    ['.docx', 'You are a compliance officer at a hospital.', 'Task 2: Draft the remediation plan as a Word document (.docx).'],
    ['.docx', 'my essay, due tomorrow', 'Background reading\nThe hubs are old.\n\nWhat to submit\n- Write the essay of 800 words as a Word document\n- Cite two sources'],
    ['.xlsx', 'ok this is a long one, i run a small trucking company and have to get this done for the board', 'I need a spreadsheet that tracks every truck with its costs.'],
    ['.docx', 'this is for my geography class, its worth 30% of my grade pls help', 'Your report should include at least two graphs. Hand in the finished report as a Word document.'],
    ['.docx', 'BIO 101 Final Paper', 'Requirements:\n• 1,200 to 1,500 words\n• Submit your paper in Word format (.docx)'],
    ['.pdf', 'homework for thursday', 'Format: PDF or Word document, 2 pages\nTurn in your essay as a PDF or Word document.'],
    ['.pptx', 'We got this RFP. Please prepare our response.', 'Proposals must be submitted as a PowerPoint presentation of no more than 15 slides.'],
    ['.xlsx', 'Hey, got the instructions from my manager, can you take care of it?', '3) Put all results into an Excel spreadsheet with one tab per year'],
    ['.xlsx', 'You are an accountant. Review this ledger and find the errors.', 'Deliverables:\n- A reconciliation workbook (.xlsx)'],
    ['.pptx', 'Turn this brief into a PowerPoint presentation for my boss.', 'Formatting\nPlease write your project and submit it as a Word document.'],
    ['.docx .xlsx', 'this is the client brief, please do it', 'Deliverables:\n- A scoring workbook (.xlsx)\n- A memo to the CFO (.docx)'],
  ]) assert.equal(kinds(brief(own, middle)), want, middle)
  const job = 'i have to do a project on this'
  for (const [own, middle, end] of [
    ['Summarize this in three sentences for me, here in the chat.', 'Formatting\nPlease write your project in MLA format and submit it as a PDF file.'],
    ['Ten tips for teams', 'Create a spreadsheet to track your costs. Make a PDF of every contract.'],
    ['Ten tips for teams', 'Instructions\nCreate a spreadsheet to track your costs. Make a PDF of every contract.', 'What do you think about this?'],
    ['what does priya want from me here?', '[09:22] Priya: Before Friday, build a clean 5-slide PowerPoint deck (.pptx) covering the results.'],
    ['write a reply to this email', 'Please prepare the report as a PDF file and send it to me before noon.'],
    ['Translate this into Spanish', 'Instructions\nPlease write your report and submit it as a Word document.'],
    ['explain this assignment to me, i dont get it', 'Deliverables:\n- A workbook (.xlsx)\n- A memo (.docx)'],
    ['whats the best way to do this homework? dont do it for me', 'Turn in your essay as a PDF or Word document.'],
    ['make this sound more professional', 'Please write your report and submit it as a Word document.'],
    ['write me a cover letter for this job', 'Requirements\nSubmit your resume as a PDF file. Create weekly reports as a PowerPoint presentation.'],
    ['turn this into flashcards', 'Instructions\nCreate a PowerPoint presentation of the cycle.'],
    ['how long will this assignment take me', 'Submit your paper in Word format (.docx)'],
    ['Look at what my professor wrote', 'Submit your paper as a PDF file.'],
    ['The river floods in most springs.', 'Instructions\nCreate a PowerPoint presentation of the floods.', 'Rewrite these instructions so that 6th graders get them.'],
    ['my boss sent me this, deal with it', 'Hi Tom,\n\nI need a PDF of the signed contract by Friday. Send me the numbers as an Excel file.\n\nBest regards\nAnna'],
    [job, 'Save time in the office\nClick File, then Save As, and save the document as a PDF file.'],
    [job, 'To share it with others, save the workbook as a PDF file. If you travel, submit your receipts as a PDF file. Employees must submit every claim as a PDF file. Vendors fill in the form and submit a PDF document.'],
    [job, 'Submit it in class. Do not create a PDF file. Never submit a Word document.'],
    [job, 'EMPLOYEE HANDBOOK EXCERPTS\nPlease write the monthly report and submit it as a PDF file.\nSubmission Requirements\nSave every claim as a PDF file.'],
    [job, 'He said, "create a PDF file of the plan," and left. "Write it as a Word document." They created a PDF file last year and saved it as a Word document.'],
    [job, 'By the end of this lesson you should be able to create a spreadsheet and save it as a PDF file.'],
  ]) assert.equal(kinds(brief(own, middle, end)), '', `${own} | ${middle}`)
  // One of the two is enough, and the model hears that.
  const [one, ...more] = wanted(ASTRONOMY), told = note([one], ASTRONOMY)
  assert.deepEqual([one.ext, more.length, list([one])], [['.docx', '.pdf'], 0, 'a Word or PDF file'])
  assert.match(told, /\.docx or \.pdf, one of them is enough/); assert.match(told, /show a chart as well[^]*matplotlib[^]*\.md file[^]*convert_doc/)
  for (const [ask, want] of [['Write a report and save it as PDF or Word.', '.pdf .docx'], ['Please save it as an Excel or CSV file.', '.xlsx .xlsm .csv'], ['Deliver it as a PDF or a Word document.', '.pdf .docx'], ['Make a Word report and a PDF of it.', '.docx|.pdf']]) assert.equal(wanted(ask).map((k) => k.ext.join(' ')).join('|'), want, ask)
  for (const [ask, want] of [['Write a Word report with a bar chart of sales.', true], ['Create a PDF report with two tables and a line chart', true], ['Make a presentation about sales and include graphs', true], [ASTRONOMY, true], ['Write a PDF guide on how to draw a bar chart.', false], ['Write a PDF about working with charts.', false], ['Make a Word memo with the chart from sales.xlsx', false],
    ['Create a PDF with a table or a chart', false], ['Make a deck with an org chart', false], ['Create a Word report without charts', false], ['make a clean bar chart PNG comparing the channels and a short 1-page PDF summary', false], ['Make budget.xlsx and add a chart into the workbook, then a pdf report', false], [brief('Summarize this for me', 'Include photos or charts to show your work.'), false]]) assert.equal(paper(ask), want, ask.slice(0, 120))
  assert.doesNotMatch(note(wanted('Write a Word report about sales.'), 'Write a Word report about sales.'), /chart/)
  // 40,000 characters without any order must not hold up the answer.
  for (const s of ['save it as the word or excel ', 'a', 'Create a b, c. ', '- Create a new one and then\n', 'THESE ARE THE ', ' ', 'word/', 'include a b c d e f ', '"a" ', 'Before one, ']) {
    const text = 'my project\n' + s.repeat(Math.ceil(40000 / s.length)), from = performance.now()
    wanted(text); long.orders(text, true); paper(text)
    assert.ok(performance.now() - from < 1500, JSON.stringify(s))
  }
  pass('420: an order in the middle of a long brief is found, and what is only material is none')
}
// 420: the person pastes what others said and only wants to know something about it. What one of them gives another to do is no file for the person,
// unless the person says so. 0.9.30 asked for a deck when somebody only wanted to know who would do it.
{
  const { wanted } = require('../app/wanted-kind.cjs'), long = require('../app/long-brief.cjs'), kinds = (s) => wanted(s).map((k) => k.ext[0]).join(' ')
  const talk = (n) => Array.from({ length: n }, (_, i) => ['Maria: The store at the harbor sold less coffee than we hoped for.', 'Tom: I saw that too, mostly on Mondays.', 'Priya: The new machine was broken for four days.'][i % 3]).join('\n')
  const call = (own, said) => `${own}\n\n${talk(40)}\n${said}\n${talk(70)}`, DECK = 'Priya: Create a PowerPoint deck by Monday.', TASKS = '\nTasks\nCreate a PowerPoint deck by Monday.\n', BOOK = 'Maria: Create an Excel workbook with the sales.'
  for (const own of ['Here is the transcript of the meeting, who said they would do the deck?', 'Here is the transcript of the meeting, who said they would do the deck', 'this is our meeting from today, what did tom agree to do?', 'Meeting transcript below. I need to know who is making the deck', 'Transcript of the weekly call', 'here are the minutes from monday - who is doing the report',
    'so maria said tom would do the presentation, is that right?', 'Notes from the zoom call, i missed it. did anyone ask me to do something?', 'I was not in this meeting, what was decided about the project', 'Here is the recording as text. Tom promised to do the slides.', 'i zoned out, which tasks are mine', 'Meeting notes attached below. Maria is going to make the deck, I only have to bring coffee.'])
    for (const said of [DECK, TASKS, BOOK]) assert.equal(kinds(call(own, said)), '', `${own} | ${said}`)
  for (const [own, said, want] of [['Transcript of our planning call. Please make the deck that Priya wants.', DECK, '.pptx'], ['The transcript below has my tasks. Finish everything I was asked to do.', DECK, '.pptx'], ['ok here is the chat from this morning, can you take care of what maria wants?', BOOK, '.xlsx'], ['tell me what you think and then build the deck', DECK, '.pptx']]) assert.equal(kinds(call(own, said)), want, own)
  for (const own of ['Report from our consultant, does it say anything about the budget?', 'Here is the project description, when is it due?', 'so this is the assignment my sister got, how hard is it', 'My coworker forwarded me this project plan and I am confused about what they want from us', 'this is the policy of my school and i wonder if they can really make us do the project'])
    assert.equal(kinds(brief(own, 'Submit your project as a PDF file.')), '', own)
  // A part about a person, a remark at the end and a polite question leave the job a job.
  for (const own of ['This is from my boss, who wants the project done by friday', 'my professor said he will grade this project on friday', 'Mr. Lopez said we have to do this project alone', 'I need to do this project and i dont know how to start, just do it for me', 'this is the whole assignment, could you please finish it, which would save my week?', 'This is my project, when you are done tell me how long it is',
    'Project for school. Do you think you can do this?', 'what i need is everything in this project done by tonight', 'We got this brief from a client and I want the project done by tonight', 'my boss needs to know if the harvest was good. do this report for me', 'We have to present this on Friday, which is why I need the whole project finished today'])
    assert.equal(kinds(brief(own, 'Submit your project as a PDF file.')), '.pdf', own)
  for (const s of ['who ', ', who said ', 'Tom said ', 'meeting ', 'need to know ', 'my boss said tom ', ', how a b ', 'and then ']) {
    const text = call(s.repeat(Math.ceil(500 / s.length)), DECK), from = performance.now()
    long.orders(text, true); long.reading(text)
    assert.ok(performance.now() - from < 300, JSON.stringify(s))
  }
  pass('420: who only wants to know what others said gets no file, and a job stays a job')
}
// What the steps of such a job get: the note for the model, the chart for the workbook, and a document without its chart is sent back.
async function longBriefs() {
  const { prepare } = require('../app/truth.cjs'), wish = require('../app/wish.cjs'), { defects } = require('../app/defects.cjs'), folder = path.join(home, 'brief')
  fs.mkdirSync(folder, { recursive: true })
  const turn = {}, body = { messages: [{ role: 'system', content: '' }, { role: 'user', content: ASTRONOMY }], tools: ['run_python', 'read', 'doc_analytics', 'write', 'glob'].map((name) => ({ function: { name } })) }
  await prepare({ engine: { state: {}, json: async () => ({}) }, body, turn, ask: ASTRONOMY, folder, mode: 'work', used: 0, attached: [] })
  assert.match(turn.truth?.note || '', /The person wants a Word or PDF file[^]*show a chart/); assert.equal(turn.truth.act, true)
  // Its order stands behind the 4,000 characters that are kept of a request.
  const late = `${'here is the brief, please do it\n\n'}${story(36)}\n\nSave the model as an Excel workbook (.xlsx) with live formulas, plus a clean bar chart.\n\nAPPENDIX\n${story(12)}`, payload = { sheets: [{ name: 'A', headers: ['Hub', 'Cost'], rows: [['North', 4], ['South', 5]] }] }
  wish.save(process.env.DSH_HOME, 'late', late, 1)
  const kept = wish.load('late')
  assert.deepEqual([kept.kinds, kept.ask.includes('bar chart'), /bar chart/.test(kept.orders)], [['.xlsx'], false, true])
  require('../app/sheet-charts.cjs').take(payload, `${kept.ask}\n${kept.orders}`)
  assert.equal(payload.charts?.[0]?.type, 'bar')
  wish.save(process.env.DSH_HOME, 'late', 'Make a budget spreadsheet', 2); assert.equal(wish.load('late').orders, undefined)
  const python = path.resolve(__dirname, '../runtime/python/python.exe')
  execFileSync(python, ['-I', '-c', `
import sys, os, docx, base64, io
os.chdir(sys.argv[1])
png = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')
for name, picture in (('bare.docx', False), ('drawn.docx', True)):
    d = docx.Document(); d.add_heading('The diameter of the Moon', 1); d.add_paragraph('The Moon is 3,474 km wide, and the measured value is 3,350 km.')
    if picture: d.add_picture(io.BytesIO(png))
    d.save(name)
`, folder], { windowsHide: true })
  const says = (file, asked) => defects(path.join(folder, file), { asked, about: '', fresh: true }).join('\n')
  assert.match(says('bare.docx', ASTRONOMY), /holds no chart and no picture[^]*convert_doc/); assert.doesNotMatch(says('drawn.docx', ASTRONOMY), /holds no chart/)
  for (const ask of ['Write a Word report about the Moon.', 'Make an Excel workbook with a chart and a Word memo about it.', 'Make a bar chart picture and a short Word report.']) assert.doesNotMatch(says('bare.docx', ask), /holds no chart/, ask)
  pass('420: the note names the file and the chart of a long brief, and a document without that chart is not in order')
}
// 227: "Put the result in A6:C6 and save the finished workbook as an .xlsx file" with a workbook attached. The app named build_spreadsheet first, which
// makes a new file, and all that stood in the workbook of the person was gone. Now that one is opened and changed, and only what is new is made anew.
async function attachedBooks() {
  const { prepare } = require('../app/truth.cjs'), { resume } = require('../app/final-check.cjs'), folder = path.join(home, 'project'), copy = path.join(home, 'kept', 'sales.xlsx').replaceAll('\\', '/')
  fs.mkdirSync(folder, { recursive: true }); fs.mkdirSync(path.dirname(copy), { recursive: true }); fs.writeFileSync(copy, 'x')
  const tools = ['run_python', 'read', 'doc_analytics', 'write', 'glob'].map((name) => ({ function: { name } }))
  const go = async (ask, { attached = ['sales.xlsx'], tables = [{ name: 'sales.xlsx', file: copy }], ...more } = {}) => {
    const turn = {}, body = { messages: [{ role: 'system', content: '' }, { role: 'user', content: ask }], tools: [...tools] }
    await prepare({ engine: { state: {}, json: async () => ({}) }, body, turn, ask, folder, mode: 'work', used: 0, selected: attached.length ? { question: '' } : undefined, attached, tables, ...more })
    return { ...turn.truth, choice: body.tool_choice, told: turn.truth?.note || '' }
  }
  const tail = (at) => `\n\nThe workbook is attached. Put the result in ${at} and save the finished workbook as an .xlsx file. Write the results as values.`
  const reported = `hey can you fix this sheet for me? How can I apply the formula '=COUNTBLANK(A3:C3)' to multiple cells in a pattern where the cell range shifts by three columns each time?` + tail('A6:C6')
  for (const ask of [reported, 'I have a column (A) in my Excel spreadsheet, and I would like to delete all values in this column that are not equal to the word "comments". I attempted to use a Find/Replace macro, but it did not work.' + tail('Sheet1!A1:A19'),
    'I want to create a new Excel list of all pairs.' + tail('G1:G2'), 'update the attached sales.xlsx to fill column D with row totals and save it as a new .xlsx', 'Sort the attached workbook by date and save it as an .xlsx file', 'Clean up my spreadsheet and export it as an Excel file',
    'Please update sales.xlsx with the new prices and return it as an Excel file', 'Remove duplicates from column B and save the finished workbook as an .xlsx file', 'Fill in the attached template and save it as an Excel file', 'Fix this file and save it into fixed.xlsx',
    'I have an Excel table with different IDs in column A and their corresponding turnover amounts in column B across different months in column C. In column D, I want to display the maximum turnover for each ID, but only show the value in the row where that maximum occurs. All other rows for that ID should be blank/empty (""). Have no header for column D and no formatting. Please do this without the MAXIFS formula. Use the MAX formula.' + tail('D2:D13'),
    "I am currently stuck on my spread sheet trying to find the sum of data in multiple columns. I'm working on a spreadsheet and need to create a formula in cell M2 that sums up the quantities of a part number listed in cell A2. If you come up with a formula, please break it down for me if you can." + tail('M2')]) {
    const t = await go(ask)
    assert.match(t.told, /openpyxl\.load_workbook\("sales\.xlsx"\)/, ask); assert.match(t.told, /Never use doc_analytics build_spreadsheet/, ask); assert.doesNotMatch(t.told, /make the file in the project folder with doc_analytics|pandas/, ask)
    assert.deepEqual([t.tool, t.act, t.choice], ['run_python', true, 'required'], ask)
  }
  for (const ask of ['make me a budget spreadsheet with the same layout as this', 'Using the attached sales workbook, create a new Excel summary report', 'Create a new workbook from the attached one and sort the rows by revenue', 'Build an Excel model from the attached data. Add a column for margin.',
    'Do not change the attached workbook. Create a new Excel file with the totals per region.', 'Add up the rows of this file and put the totals in a new spreadsheet', 'Make budget.xlsx from this and add a chart to the workbook', 'clean and sort all my files into a budget spreadsheet', 'Deliverables:\n- A reconciliation workbook (.xlsx)\n- A memo to the CFO (.docx)', 'Review the ledger and prepare an Excel workbook with your corrections']) {
    const t = await go(ask)
    assert.match(t.told, /doc_analytics with build_spreadsheet, or run_python/, ask); assert.doesNotMatch(t.told, /load_workbook/, ask)
  }
  assert.doesNotMatch((await go('Fix this table and save it as an Excel file', { attached: ['sales.csv'], tables: [{ name: 'sales.csv', file: copy }] })).told, /load_workbook/, 'a csv is no workbook')
  assert.doesNotMatch((await go('how do i sort this sheet?')).told, /load_workbook/, 'a question changes nothing')
  assert.match((await go(reported, { tables: [] })).told, /load_workbook\("sales\.xlsx"\)/, 'a workbook of a few rows counts, too')
  // A table that stands among other text brings its own step for questions. A workbook that is to be changed keeps this one.
  const among = await go('Sort the attached workbook by date and save it as an .xlsx file', { tables: [{ name: 'sales.xlsx', file: copy, among: true }] })
  assert.match(among.told, /load_workbook\("sales\.xlsx"\)/); assert.doesNotMatch(among.told, /What is attached/); assert.equal(among.tool, 'run_python')
  const both = await go('Sort the attached workbook by date and save it as an Excel file. Then write a one page Word memo about it.')
  assert.match(both.told, /load_workbook[^]*The person wants a Word file/); assert.equal(both.tool, undefined, 'a memo needs other tools as well')
  fs.writeFileSync(path.join(folder, 'sales.xlsx'), 'another one')
  assert.ok((await go(reported)).told.includes(`load_workbook("${copy}")`), 'a file of that name in the project is another one')
  fs.unlinkSync(path.join(folder, 'sales.xlsx'))
  // The answer came without a file: the reminder must not lead to a new workbook either.
  const sort = 'Sort the attached workbook by date and save it as an .xlsx file', t = await go(sort), messages = [{ role: 'user', content: sort }, { role: 'tool', tool_call_id: 'q', content: 'date,amount' }]
  let told = ''
  await resume({ json: async (_u, b) => ((told ||= b.messages.at(-1).content), {}) }, { messages, tools }, { messages }, { folder, turn: { ids: new Set(['q']), at: Date.now(), truth: t }, said: 'The rows are sorted by date now.', room: 9000 })
  assert.match(told, /does not exist[^]*load_workbook/); assert.doesNotMatch(told, /with doc_analytics with build_spreadsheet/)
  pass('An attached workbook that is to be changed is opened and never made anew, and a new one still is')
}
const MAKE = String.raw`
import base64, io, mailbox, os, sqlite3, sys, zipfile
from email.message import EmailMessage
os.chdir(sys.argv[1])
def mail(subject, body, html=None, attach=None, coded=True):
    m = EmailMessage(); m['From'] = 'Zoë Ångström <zoe@example.org>'; m['To'] = 'office@example.org'; m['Subject'] = subject; m['Date'] = 'Tue, 01 Dec 2026 09:00:00 +0100'
    m.set_content(body, cte='base64' if coded else '7bit')
    if html: m.add_alternative(html, subtype='html')
    if attach: m.add_attachment(attach, maintype='application', subtype='pdf', filename='Rechnung März.pdf')
    return m
open('a.eml','wb').write(bytes(mail('Überweisung für Flat 7', 'The meter shows 4711 kWh.\nGrüße', attach=b'x' * 3000)))
only = EmailMessage(); only['Subject'] = 'Offer'; only.set_content('<html><head><style>p{color:red}</style></head><body><p>Total &euro; 1,250</p><table><tr><td>Desk</td><td>990</td></tr></table></body></html>', subtype='html', cte='quoted-printable')
open('b.eml','wb').write(bytes(only))
open('plain.eml','wb').write(bytes(mail('Plain one', 'The secret word is walnut.', coded=False)))
box = mailbox.mbox('c.mbox')
for i in range(3): box.add(mail(f'Letter {i + 1}', f'Number {i + 100}'))
box.flush(); box.close()
NS = 'xmlns:office="o" xmlns:text="t" xmlns:table="b" xmlns:draw="d"'
def od(name, body):
    with zipfile.ZipFile(name, 'w') as z:
        z.writestr('content.xml', f'<office:document-content {NS}><office:automatic-styles><x>style words</x></office:automatic-styles><office:body>{body}</office:body></office:document-content>')
od('d.odt', '<office:text><text:h text:outline-level="2">Fees</text:h><text:p>Pay <text:span>40</text:span> euros &amp; go</text:p><table:table table:name="T"><table:table-row><table:table-cell><text:p>Desk</text:p></table:table-cell><table:table-cell><text:p>990</text:p></table:table-cell></table:table-row></table:table></office:text>')
od('e.ods', '<office:spreadsheet><table:table table:name="Rent &amp; more"><table:table-row><table:table-cell><text:p>Flat</text:p></table:table-cell><table:table-cell table:number-columns-repeated="2"><text:p>7</text:p></table:table-cell><table:table-cell/><table:table-cell><text:p>end</text:p></table:table-cell><table:table-cell table:number-columns-repeated="16000"/></table:table-row></table:table><table:table table:name="Second"><table:table-row><table:table-cell><text:p>x</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet>')
od('f.odp', '<office:presentation><draw:page draw:name="p1"><text:p>First slide</text:p></draw:page><draw:page draw:name="p2"><text:p>Goal 2027</text:p></draw:page></office:presentation>')
with zipfile.ZipFile('g.epub', 'w') as z:
    z.writestr('META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/book.opf"/></rootfiles></container>')
    z.writestr('OEBPS/book.opf', '<package><manifest><item href="two%20b.xhtml" id="b"/><item id="a" href="one.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>')
    z.writestr('OEBPS/two b.xhtml', '<html><body><h1>Second</h1><p>The key is under the pot.</p></body></html>')
    z.writestr('OEBPS/one.xhtml', '<html><body><h1>First</h1><p>Hello</p></body></html>')
open('h.rtf','wb').write(rb"{\rtf1\ansi\ansicpg1252{\fonttbl{\f0 Arial;}}{\*\generator Word 2.0;}\f0 Price: \'80 1.250\par Gr\'fc\'dfe \u8222?quoted\u8220?\par\trowd Desk\cell 990\cell\row}")
open('m.rtf','wb').write(rb"{\rtf1\ansi{\fonttbl{\f0 Arial;}}\pard\b\fs36 Well report\b0\fs22\par\pard Pump one runs since May without any fault at all.\par\pard\b Costs\b0\par\pard\b Note:\b0  the price holds.\line second line\par}")
import docx
from docx.shared import Pt
w = docx.Document(); w.add_paragraph().add_run('Harbour rules').font.size = Pt(20)
w.add_paragraph('Boats must leave the harbour before noon on every first Monday of the month, without exception.')
w.add_paragraph().add_run('Fees').bold = True
q = w.add_paragraph(); q.add_run('Note: ').bold = True; q.add_run('fees rise in May, and nobody is told about it before then.')
w.add_paragraph('Annex', style='Title'); w.save('n.docx')
db = sqlite3.connect('i.db'); db.execute('create table repairs(id integer primary key, flat text, cost real)'); db.executemany('insert into repairs(flat,cost) values(?,?)', [(f'Flat {i}', i * 10.5) for i in range(1, 41)]); db.execute('create view dear as select * from repairs where cost>300'); db.commit(); db.close()
open('other.xyz','wb').write(b'x'); open('other.db','wb').write(b'\x00\x01notes of another program' * 9)
with zipfile.ZipFile('j.zip', 'w') as z:
    z.write('i.db', 'office/2025/old.db'); z.writestr('office/readme.txt', 'One line for each repair.'); z.writestr('big.bin', b'\0' * 5000)
import duckdb
duckdb.sql("copy (select i as id, 'n' || i as name from range(25) t(i)) to 'k.parquet' (format parquet)")
from fpdf import FPDF
p = FPDF(); p.set_font('Helvetica', size=11)
for i in range(60): p.add_page(); p.multi_cell(0, 5, f'Page number {i + 1}. ' + 'The committee reviewed the plan and agreed on it. ' * 30)
p.output('long.pdf')
# A reported mail with faked links, as attackers write it, and what real programs do with mails.
HEAD = b"""Return-Path: <bounce@mailer.example.net>
Received: from mx1.corp.example by mbox.corp.example; Tue, 1 Dec 2026 09:14:05 +0000
Received: from mailer.example.net (unknown [203.0.113.77]) by mx1.corp.example; Tue, 1 Dec 2026 09:14:02 +0000
Authentication-Results: mx1.corp.example; spf=fail smtp.mailfrom=mailer.example.net;
 dkim=none; dmarc=fail
X-Originating-IP: [203.0.113.77]
X-Mailer: Bulk 3
From: "Bank" <support@bank.example.com>
From: other@mailer.example.net
To: anna@corp.example
Message-ID: <[1@x]>
Subject: Account locked
MIME-Version: 1.0
"""
trap = b"""<html><body><p>Your account is locked, act today.</p><a href="http://198.51.100.23/login?u=anna">https://www.bank.example.com/login</a> <A HREF='https://bank.example.com/help'>Help pages</A>
<a href="https://news.bank.example.com/x">bank.example.com</a><img src="http://198.51.100.23/open.gif?u=anna" width=1><img src="cid:logo"><form action="http://198.51.100.23/post"><input name=pw></form></body></html>"""
phish = HEAD + b'Content-Type: multipart/mixed; boundary="B"\n\n--B\nContent-Type: multipart/alternative; boundary="A"\n\n--A\nContent-Type: text/plain\n\nPlease use an HTML mail program.\n--A\nContent-Type: text/html\nContent-Transfer-Encoding: base64\n\n' + base64.encodebytes(trap) + b'--A--\n--B\nContent-Type: application/pdf; name="invoice.pdf.exe"\nContent-Disposition: attachment; filename="invoice.pdf.exe"\nContent-Transfer-Encoding: base64\n\n' + base64.encodebytes(b'harmless') + b'--B--\n'
open('phish.eml','wb').write(phish)
from email import message_from_bytes, policy
told = mail('Is this real?', 'Please look at the attached mail.'); told.add_attachment(message_from_bytes(phish, policy=policy.default)); open('reported.eml','wb').write(told.as_bytes())
told = mail('Is this real?', 'Please look.'); told.add_attachment(phish, maintype='application', subtype='octet-stream', filename='strange.eml'); open('reported2.eml','wb').write(told.as_bytes())
same = mail('Offer', 'The desk costs 990 euros until Friday.', '<p>The desk costs <b>990</b> euros until Friday. <a href="https://shop.example.org/desk">See it</a></p>'); open('same.eml','wb').write(bytes(same))
two = b'From: a@example.org\nSubject: Is this real?\nMIME-Version: 1.0\nContent-Type: multipart/mixed; boundary="Q"\n\n--Q\nContent-Type: text/plain\n\nPlease look.\n--Q\nContent-Type: %s; name="%s"\nContent-Transfer-Encoding: base64\nContent-Disposition: attachment; filename="%s"\n\n%s--Q--\n'
open('reported3.eml','wb').write(two % (b'message/rfc822', b'strange.eml', b'strange.eml', base64.encodebytes(phish))); open('page.eml','wb').write(two % (b'application/octet-stream', b'login.htm', b'login.htm', base64.encodebytes(trap)))
links = [('b\u00fccher.example', 'https://xn--bcher-kva.example/new'), ('Visit https://www.example.org!', 'https://example.org/'), ('README.md', 'https://code.example.net/a'), ('www.\u200bexample.org', 'https://example.org/z'), ('https://www.example.org', 'https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fwww.example.org%2Fdesk&data=05')]
page = lambda rows: ''.join(f'<p><a href="{u}">{s}</a></p>' for s, u in rows)
open('usual.eml','wb').write(bytes(mail('News', 'x', page(links))))
open('wrapped.eml','wb').write(bytes(mail('News', 'x', page([('https://www.example.org', 'https://eur01.safelinks.protection.outlook.com/?url=http%3A%2F%2F198.51.100.23%2Fwrapped&data=05')]))))
same = ' '.join(f'word{i}' for i in range(100)); open('nearly.eml','wb').write(bytes(mail('Bill', same + ' account 1111', f'<p>{same} account 9999</p>')))
open('onlyzip.eml','wb').write(b'From: a@example.org\nSubject: x\nMIME-Version: 1.0\nContent-Type: application/zip; name="invoice.zip"\nContent-Transfer-Encoding: base64\n\nUEsDBA==\n')
open('broken.eml','wb').write(b'From: a@example.org\nSubject: x\nContent-Type: multipart/mixed; boundary="Z"\n\nno parts here, visible text\n')
box = mailbox.mbox('led.mbox'); box.add(phish.replace(b'From: other@mailer.example.net\n', b'')); box.flush(); box.close()
open('outlook.msg','wb').write(b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1' + b'\0' * 600); open('robot.msg','w').write('float64 x\nfloat64 y\n')
p = FPDF(); p.set_font('Helvetica', size=8); p.add_page()
for i in range(130): p.cell(0, 6, f'More {i}', link=f'https://example.org/{i}', new_x='LMARGIN', new_y='NEXT')
p.cell(0, 6, 'https://www.bank.example.com', link='http://198.51.100.23/late'); p.output('manylinks.pdf')
p = FPDF(); p.set_font('Helvetica', size=12); p.add_page(); p.cell(0, 10, 'Open your invoice at https://www.bank.example.com', link='http://198.51.100.23/pdf'); p.output('led.pdf')
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
w = docx.Document(); q = w.add_paragraph('Open your invoice: ')
for shown, to in (('https://www.bank.example.com', 'http://198.51.100.23/doc?a=1&b=2'), ('https://example.org/same', 'https://example.org/same')):
    h = OxmlElement('w:hyperlink'); h.set(qn('r:id'), w.part.relate_to(to, 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink', is_external=True)); r = OxmlElement('w:r'); t = OxmlElement('w:t'); t.text = shown; r.append(t); h.append(r); q._p.append(h)
w.save('led.docx')
`
async function main() {
  await attachedBooks()
  await longBriefs()
  const work = path.join(home, 'work')
  fs.mkdirSync(work, { recursive: true }); fs.mkdirSync(path.join(home, 'home'), { recursive: true })
  fs.writeFileSync(path.join(home, 'make.py'), MAKE)
  execFileSync(path.resolve(__dirname, '../runtime/python/python.exe'), ['-I', path.join(home, 'make.py'), work], { stdio: 'inherit' })
  const at = (f) => path.join(work, f)
  const names = ['a.eml', 'b.eml', 'c.mbox', 'd.odt', 'e.ods', 'f.odp', 'g.epub', 'h.rtf', 'm.rtf', 'n.docx', 'i.db', 'j.zip', 'k.parquet', 'long.pdf']
  const got = Object.fromEntries(await Promise.all(names.map(async (f) => [f, await docs.text(at(f))])))

  assert.match(got['a.eml'], /From: Zoë Ångström <zoe@example\.org>/); assert.match(got['a.eml'], /Subject: Überweisung für Flat 7/)
  assert.match(got['a.eml'], /Attachments: Rechnung März\.pdf \(application\/pdf, 3 KB\)/); assert.match(got['a.eml'], /4711 kWh\.\nGrüße/)
  assert.match(got['b.eml'], /Total € 1,250/); assert.match(got['b.eml'], /Desk \| 990/); assert.doesNotMatch(got['b.eml'], /color|</)
  assert.match(got['c.mbox'], /\[mail 3\][\s\S]*Subject: Letter 3[\s\S]*Number 102/)
  pass('mails are read with their words, not their encoding')

  assert.match(got['d.odt'], /## Fees\nPay 40 euros & go/); assert.match(got['d.odt'], /Desk \| 990/); assert.doesNotMatch(got['d.odt'], /style words/)
  assert.match(got['e.ods'], /\[sheet Rent & more\]\s+Flat \| 7 \| 7 \|  \| end\n/); assert.match(got['e.ods'], /\[sheet Second\]\s+x/)
  assert.match(got['f.odp'], /\[slide 2\]\s+Goal 2027/)
  assert.match(got['g.epub'], /\[part 1\]\s+First[\s\S]*\[part 2\]\s+Second[\s\S]*under the pot/)
  assert.match(got['h.rtf'], /^\[This is the text taken out of h\.rtf\. A script gets the same with: from read_any import text; text\(path\)\]\nPrice: € 1\.250\nGrüße „quoted“\nDesk \| 990/); assert.doesNotMatch(got['h.rtf'], /Arial|Word/)
  assert.match(got['m.rtf'], /\]\n# Well report\nPump one[^\n]*\n## Costs\nNote: the price holds\.\nsecond line/)
  assert.match(got['n.docx'], /# Harbour rules\nBoats[^\n]*\n## Fees\nNote: fees[^\n]*\n# Annex/)
  pass('OpenDocument, e-books and rich text')
  pass('a heading is known by its style, its size or its bold letters')

  assert.match(got['i.db'], /2 tables: repairs, dear[\s\S]*\[table repairs\]\s+40 rows\. Columns: id INTEGER, flat TEXT, cost REAL\nid \| flat \| cost\n1 \| Flat 1 \| 10\.5/)
  assert.equal(docs.text(at('other.db')), undefined, 'a file of another program is left alone')
  assert.match(got['j.zip'], /3 files:\noffice\/2025\/old\.db \(\d+ KB\)[\s\S]*not beside the archive[\s\S]*One line for each repair/)
  assert.match(got['k.parquet'], /25 rows\. Columns: id BIGINT, name VARCHAR/)
  pass('archives and databases show what is inside and how to go on')

  const first = got['long.pdf'].split('\n')[0], kept = /plain text: (.+?)\]$/.exec(first)?.[1]
  assert.match(first, /^\[60 parts, \d+ words\. To find something in it use grep/); assert.match(fs.readFileSync(kept, 'utf8'), /\[page 60\]\s+Page number 60/)
  pass('a long document says first how to find something in it')

  const hit = async (pattern) => docs.search({ pattern }, work)
  assert.match(await hit('4711'), /a\.eml/); assert.match(await hit('under the pot'), /g\.epub/)
  assert.doesNotMatch(await hit('walnut'), /plain\.eml/, 'the normal search has this one already')
  pass('the text search looks inside them too')
  // Logs that are packed, or written in the letters of older programs.
  const zlib = require('node:zlib'), py = (code) => execFileSync(path.resolve(__dirname, '../runtime/python/python.exe'), ['-c', 'import sys; sys.path.insert(0, sys.argv[1]); sys.stdout.reconfigure(encoding="utf-8")\nfrom read_any import text, table\n' + code, path.resolve(__dirname, '../runtime/python')], { cwd: work, encoding: 'utf8' }).trim()
  fs.writeFileSync(at('auth.log.1.gz'), zlib.gzipSync('für 192.0.2.10\r\n'.repeat(30))); fs.writeFileSync(at('web.csv.gz'), zlib.gzipSync('ip,n\n192.0.2.1,4\n')); fs.writeFileSync(at('all.tar.gz'), zlib.gzipSync('x'))
  assert.equal(py("print(text('auth.log.1.gz').count('für 192.0.2.10\\n'), table('web.csv.gz'))"), "30 [{'ip': '192.0.2.1', 'n': '4'}]")
  assert.match(py("try: text('all.tar.gz')\nexcept ValueError as e: print(e)"), /several files.*tarfile/)
  const annotate = require('../app/step-notes.cjs').annotate, told = (name, why, tool = 'read') => annotate([{ role: 'user', content: 'Look into it' }, { role: 'assistant', content: '', tool_calls: [{ id: 'r', type: 'function', function: { name: tool, arguments: JSON.stringify({ file_path: name }) } }] }, { role: 'tool', tool_call_id: 'r', content: `Error: cannot ${tool} "${name}": ${why}` }], {}, work).at(-1).content
  fs.writeFileSync(at('old.log'), Buffer.from('für Müller\r\n', 'latin1')); fs.writeFileSync(at('wide.txt'), Buffer.from('\ufefflogon\r\n', 'utf16le')); fs.writeFileSync(at('zero.log'), 'a\0\0\nb'); fs.writeFileSync(at('pic.txt'), Buffer.from([1, 0, 2, 0, 3]))
  assert.match(told('old.log', 'invalid UTF-8 text'), /older Windows encoding[^]*from read_any import text; text\(path\)/)
  assert.match(told('wide.txt', 'binary file'), /text in UTF-16[^]*read_any/); assert.doesNotMatch(told('wide.txt', 'binary file'), /no text/)
  assert.match(told('wide.txt', 'binary file', 'edit'), /encoding="utf-16"/); assert.match(told('zero.log', 'binary file'), /zero bytes[^]*read_any/)
  assert.match(told('pic.txt', 'binary file'), /holds bytes that are no text/)
  assert.equal(py("print([text(f) for f in ('old.log', 'wide.txt')])"), "['für Müller\\n', 'logon\\n']")
  pass('packed logs and logs in other encodings are read, or the way to read them is named')

  const seen = Object.fromEntries(await Promise.all(['phish.eml', 'reported.eml', 'reported2.eml', 'reported3.eml', 'page.eml', 'usual.eml', 'wrapped.eml', 'nearly.eml', 'manylinks.pdf', 'same.eml', 'onlyzip.eml', 'broken.eml', 'led.mbox', 'led.pdf', 'led.docx'].map(async (f) => [f, await docs.text(at(f))])))
  const led = /https:\/\/www\.bank\.example\.com\/login -> http:\/\/198\.51\.100\.23\/login\?u=anna {2}\[shows bank\.example\.com, leads to 198\.51\.100\.23\]/
  assert.match(seen['phish.eml'], led); assert.match(seen['phish.eml'], /Careful: 1 link shows one address and leads to another/); assert.match(seen['phish.eml'], /Help pages -> https:\/\/bank\.example\.com\/help\n/); assert.match(seen['phish.eml'], /bank\.example\.com -> https:\/\/news\.bank\.example\.com\/x\n/)
  assert.match(seen['phish.eml'], /form[^\n]*: http:\/\/198\.51\.100\.23\/post/i); assert.match(seen['phish.eml'], /outside[^\n]*: http:\/\/198\.51\.100\.23\/open\.gif\?u=anna/i); assert.doesNotMatch(seen['phish.eml'], /cid:logo/)
  assert.match(seen['phish.eml'], /use an HTML mail program[\s\S]*HTML[^\n]*something else:\nYour account is locked, act today/); assert.match(seen['phish.eml'], /invoice\.pdf\.exe \(application\/pdf, 8 bytes\)/)
  assert.match(seen['same.eml'], /HTML version with nearly the same words/); assert.equal(seen['same.eml'].match(/990/g).length, 1); assert.match(seen['same.eml'], /See it -> https:\/\/shop\.example\.org\/desk/)
  assert.match(await hit('198\\.51\\.100\\.23/login'), /phish\.eml/)
  pass('a mail shows where its links lead and what its HTML part says')
  assert.match(seen['phish.eml'], /From: other@mailer\.example\.net/); assert.match(seen['phish.eml'], /Return-Path: <bounce@mailer\.example\.net>/); assert.match(seen['phish.eml'], /Authentication-Results: [^\n]*spf=fail[^\n]*dmarc=fail\n/); assert.equal(seen['phish.eml'].match(/^Received: /gm).length, 2); assert.match(seen['phish.eml'], /203\.0\.113\.77/); assert.match(seen['phish.eml'], /not shown[^\n]*: X-Mailer/i)
  assert.equal(seen['led.mbox'].match(/^Received: /gm)?.length, 2, 'a small archive shows the way of each mail (issue 91)'); assert.match(seen['led.mbox'], led)
  pass('the headers that show who sent a mail are there, and the others are named')
  assert.doesNotMatch(seen['usual.eml'], /Careful|\[shows/); assert.match(seen['usual.eml'], /-> https:\/\/www\.example\.org\/desk {2}\[through Microsoft Safe Links\]/); assert.match(seen['wrapped.eml'], /Careful: 1 link[\s\S]*-> http:\/\/198\.51\.100\.23\/wrapped {2}\[shows example\.org, leads to 198\.51\.100\.23\]/)
  pass('ordinary links are not called false: umlauts, a full stop, a file name, and links that Outlook rewrote')
  assert.match(seen['nearly.eml'], /nearly the same words\. Only there: 9999/); assert.match(seen['page.eml'], /form[^\n]*login\.htm[^\n]*: http:\/\/198\.51\.100\.23\/post/)
  pass('what only the HTML part or an attached page says is named')
  for (const f of ['reported.eml', 'reported2.eml', 'reported3.eml']) { assert.match(seen[f], /Is this real\?[\s\S]*Mail inside this mail[\s\S]*Subject: Account locked[\s\S]*act today/); assert.match(seen[f], led); assert.doesNotMatch(seen[f], /0 bytes/) }
  assert.match(seen['onlyzip.eml'], /Attachments: invoice\.zip \(application\/zip, 4 bytes\)/); assert.match(seen['broken.eml'], /no parts here, visible text/)
  pass('a mail inside a mail is opened, and a mail that is only an attachment names it')
  for (const f of ['led.pdf', 'led.docx']) { assert.match(seen[f], /https:\/\/www\.bank\.example\.com -> http:\/\/198\.51\.100\.23\/(?:pdf|doc\?a=1&b=2)/, f); assert.doesNotMatch(seen[f], /same -> /); assert.match(await docs.view(at(f)), /-> http:\/\/198\.51\.100\.23/) }
  assert.match(seen['manylinks.pdf'], /late {2}\[shows bank\.example\.com, leads to 198\.51\.100\.23\]\nMore 0 ->/, 'a false link is not cut off behind a hundred others')
  pass('a PDF and a Word file name links that lead elsewhere')
  await assert.rejects(Promise.resolve(docs.text(at('outlook.msg'))), /Outlook[\s\S]*Save as[\s\S]*Nothing in this mail was checked/); assert.equal(docs.text(at('robot.msg')), undefined, 'a text file of another program is left alone')
  const pro = await require('../app/pro-workbench.cjs').docAnalytics({ action: 'extract_doc', file: at('outlook.msg') }, work), odd = await require('../app/pro-workbench.cjs').docAnalytics({ action: 'extract_doc', file: at('other.xyz') }, work)
  assert.match(pro.error, /Outlook[\s\S]*Save as/); assert.doesNotMatch(pro.error, /ValueError|Damaged/); assert.match(odd.error, /\.eml/)
  assert.match(await hit('4711'), /outlook\.msg/); assert.doesNotMatch(await hit('float64'), /robot\.msg/, 'the normal search has this one already')
  pass('a damaged Outlook mail says how to go on')
  console.log(`${n} checks passed.`)
}
main().catch((e) => { console.error('FAIL', e); process.exitCode = 1 }).finally(() => fs.rmSync(home, { recursive: true, force: true }))
