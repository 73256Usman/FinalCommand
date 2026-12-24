'use strict'
// Word, PDF and PowerPoint files: do tables, pictures and letters of every language arrive, and does the
// result say honestly what is in the file? Also the Git tool in a folder of its own, and cut search lists.
const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { execFileSync, spawnSync } = require('node:child_process')
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-office-')))
process.env.DSH_HOME = path.join(home, 'home')
const pro = require('../app/pro-workbench.cjs'), docs = require('../app/document-search.cjs')
const python = path.resolve(__dirname, '../runtime/python/python.exe')
const py = (code, ...args) => execFileSync(python, ['-I', '-c', code, ...args], { cwd: home, encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf8', PYTHONUTF8: '1' } })
let n = 0
const pass = (name) => { n++; console.log('PASS ' + name) }
const keep = process.argv[2]
async function main() {
  fs.mkdirSync(path.join(home, 'home')); fs.mkdirSync(path.join(home, 'out/pics'), { recursive: true })
  py('from PIL import Image,ImageDraw\ni=Image.new("RGB",(900,500),"white");d=ImageDraw.Draw(i)\nfor k in range(5): d.rectangle([80+160*k,400-60*k,190+160*k,450],fill=(31,78,120))\ni.save("out/pics/chart.png")')
  fs.writeFileSync(path.join(home, 'out/report.md'), '# Yearly review\n\nIntro with **bold** words, 1.250 €, Grüße, Łódź and Привет.\n- first point\n- second point\n\n## Money\n\n| Region | Revenue |\n|---|---:|\n| East | 4,096 |\n| Łódź | 3,958 |\n\n![Revenue by region](pics/chart.png)\n\n## Risks\n\n1. Rent\n2. Power\n')
  const [word, pdf] = await Promise.all(['docx', 'pdf'].map((k) => pro.docAnalytics({ action: 'convert_doc', file: 'out/report.md', outputPath: 'out/report.' + k }, home)))
  assert.equal(word.pictures, 1, JSON.stringify(word)); assert.equal(word.tables, 1); assert.deepEqual(word.headings, ['Yearly review', 'Money', 'Risks'])
  assert.equal(pdf.engine, 'browser', 'Edge is part of Windows')
  assert.equal(pdf.pictures, 1, JSON.stringify(pdf)); assert.ok(pdf.pages >= 1)
  const said = await docs.text(path.join(home, 'out/report.pdf'))
  assert.match(said, /Łódź and Привет/); assert.match(said, /€/); assert.doesNotMatch(said, /\|---|\*\*|!\[/)
  pass('Markdown becomes Word and PDF with its table, picture and every letter')

  const back = await pro.docAnalytics({ action: 'convert_doc', file: 'out/report.docx', outputPath: 'out/again.pdf' }, home)
  assert.equal(back.pictures, 1, JSON.stringify(back)); assert.match(await docs.text(path.join(home, 'out/again.pdf')), /Łódź\s+3,958/)
  fs.writeFileSync(path.join(home, 'out/lost.md'), '# A\n\n![x](nowhere.png)\n')
  const lost = await pro.docAnalytics({ action: 'convert_doc', file: 'out/lost.md', outputPath: 'out/lost.docx' }, home)
  assert.deepEqual(lost.missingPictures, ['nowhere.png'], JSON.stringify(lost)); assert.match(lost.note, /not in the file/)
  assert.match((await pro.docAnalytics({ action: 'convert_doc', file: 'out/pics/chart.png', outputPath: 'out/x.pdf' }, home)).error, /Cannot convert/)
  pass('Word becomes PDF with its picture, and a lost picture is named')

  // A document can name any address and any other file of the PC. Converting it fetches neither.
  const asked = [], listener = require('node:http').createServer((q, r) => { asked.push(q.url); r.writeHead(404).end() })
  await new Promise((go) => listener.listen(0, '127.0.0.1', go))
  const far = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-office-far-'))), there = far.replaceAll('\\', '/')
  fs.writeFileSync(path.join(far, 'private.txt'), 'FAR-MARK-551 a line from another folder\n'); fs.copyFileSync(path.join(home, 'out/pics/chart.png'), path.join(far, 'scan.png'))
  fs.mkdirSync(path.join(home, 'pull')) // In a folder of its own: the picture lies one folder up and beside, inside the project.
  const logo = 'http://127.0.0.1:' + listener.address().port + '/logo.png?words=from-the-document'
  fs.writeFileSync(path.join(home, 'pull/pull.md'), '# Pull\n\n![logo](' + logo + ')\n\n![own](../out/pics/chart.png)\n\n<img src="../out/pics/chart.png" width="200">\n\n![scan](' + there + '/scan.png)\n')
  fs.writeFileSync(path.join(home, 'pull/pull.rst'), 'Pull\n====\n\n.. include:: ' + there + '/private.txt\n\nown words\n')
  fs.writeFileSync(path.join(home, 'pull/pull.html'), '<h1>Pull</h1><p>own words</p><img src="' + logo + '"><img src="../out/pics/chart.png">')
  const pulled = {}
  for (const [from, to] of [['pull.md', 'pull.docx'], ['pull.md', 'pull.pdf'], ['pull.md', 'pulled.html'], ['pull.rst', 'rst.docx'], ['pull.html', 'html.docx']]) pulled[to] = await pro.docAnalytics({ action: 'convert_doc', file: 'pull/' + from, outputPath: 'pull/' + to }, home)
  const joined = await pro.docAnalytics({ action: 'convert_doc', files: ['pull/pull.md', 'out/lost.md'], outputPath: 'pull/joined.docx' }, home)
  await new Promise((go) => listener.close(go))
  assert.deepEqual(asked, [], 'A document made the PC ask another address: ' + JSON.stringify(pulled))
  assert.equal(pulled['pull.docx'].pictures, 1, JSON.stringify(pulled['pull.docx'])); assert.deepEqual(pulled['pull.docx'].missingPictures, [logo, there + '/scan.png']); assert.match(pulled['pull.docx'].note, /not in the file.*saved there first/)
  assert.ok(pulled['pull.pdf'].pictures >= 1, JSON.stringify(pulled['pull.pdf']))
  assert.equal(fs.readFileSync(path.join(home, 'pull/pulled.html'), 'utf8').split('data:image/png;base64').length - 1, 2, 'the picture beside the source arrives, also where the source names it as a tag')
  const rst = await docs.text(path.join(home, 'pull/rst.docx'))
  assert.match(rst, /own words/); assert.doesNotMatch(rst, /FAR-MARK-551/); assert.deepEqual(pulled['rst.docx'].notIncluded, [there + '/private.txt'], JSON.stringify(pulled['rst.docx'])); assert.match(pulled['rst.docx'].note, /not read/)
  assert.equal(pulled['html.docx'].pictures, 1, JSON.stringify(pulled['html.docx'])); assert.deepEqual(pulled['html.docx'].missingPictures, [logo])
  assert.equal(joined.pictures, 1, JSON.stringify(joined)); assert.deepEqual(joined.missingPictures, [logo, there + '/scan.png', 'nowhere.png'])
  fs.rmSync(far, { recursive: true, force: true })
  pass('converting a document fetches no address and no other file of the PC, and says what is missing')

  // Without a browser on the PC the simpler way has to work as well.
  py('import pathlib,fc_pro,fc_office as o\no._browser=lambda:None\nr=o.convert(pathlib.Path("out/report.md"),pathlib.Path("out/simple.pdf"),fc_pro.PANDOC_EXE)\nassert r["engine"]=="fpdf2" and r["pictures"]==1, r')
  assert.match(await docs.text(path.join(home, 'out/simple.pdf')), /Łódź and Привет/)
  pass('the PDF also works without a browser')

  const deck = await pro.docAnalytics({ action: 'build_slides', outputPath: 'out/deck.pptx', slides: [
    { title: 'Yearly review', subtitle: 'For the management' },
    { title: 'Revenue', subtitle: 'By region', bullets: ['East is **first**', { text: 'by a little', level: 1 }], image: 'out/pics/chart.png' },
    { title: 'Only the picture', image: 'pics/chart.png' },
    { title: 'Numbers', table: [['Region', 'Revenue'], ['East', 4096]], notes: 'Say thanks' },
    { title: 'Words', bullets: '- one\n- two' },
  ] }, home)
  assert.equal(deck.slideCount, 5, JSON.stringify(deck)); assert.equal(deck.pictures, 2); assert.equal(deck.tables, 1)
  const shapes = JSON.parse(py('import json,pptx\nd=pptx.Presentation("out/deck.pptx")\nprint(json.dumps([[(x.left,x.top,x.left+x.width,x.top+x.height,x.has_text_frame and x.text_frame.text or "") for x in s.shapes] for s in d.slides]+[[d.slide_width,d.slide_height]]))'))
  const [W, H] = shapes.pop()
  for (const s of shapes) for (const [a, b, c, d] of s) assert.ok(a >= 0 && b >= 0 && c <= W + 1 && d <= H + 1, 'a shape leaves the slide')
  assert.match(JSON.stringify(shapes[1]), /East is first/); assert.match(JSON.stringify(shapes[1]), /By region/); assert.match(JSON.stringify(shapes[4]), /"one\\ntwo"/)
  assert.match((await pro.docAnalytics({ action: 'build_slides', outputPath: 'out/no.pptx', slides: [{ title: 'x', image: 'gone.png' }] }, home)).error, /gone\.png, which does not exist/)
  assert.ok(!fs.existsSync(path.join(home, 'out/no.pptx')))
  pass('slides hold pictures, tables, subtitles and notes inside their edges')

  const { gitOps } = require('../app/dev-workbench.cjs')
  const made = await gitOps({ action: 'init', folder: 'out' }, home)
  assert.equal(made.exitCode, 0, JSON.stringify(made)); assert.equal(made.repositoryFolder, path.join(home, 'out')); assert.ok(made.holds.includes('report.md'))
  assert.ok(fs.existsSync(path.join(home, 'out/.git')) && !fs.existsSync(path.join(home, '.git')))
  assert.match((await gitOps({ action: 'status', folder: 'nowhere' }, home)).error, /does not exist/)
  assert.ok((await gitOps({ action: 'status', folder: 'out' }, home)).changedCount > 3)
  pass('Git works in the folder that was asked for')

  // A list that is cut says so, and short lists leave their space to long ones.
  py('from fpdf import FPDF\nd=FPDF();d.set_font("Helvetica",size=11)\nfor i in range(45):\n d.add_page();d.multi_cell(0,6,f"Contract HC-{201+i} is between Harbour Group and Partner{chr(65+i%26)}{i} Ltd. It costs {900+i} dollars a year.")\nd.output("deals.pdf")')
  const file = path.join(home, 'deals.pdf'), seen = await docs.view(file, { find: 'contract, supplier, end date, dollars, harbour group' })
  assert.equal((seen.match(/Partner\w+/g) || []).length, 45, 'every place fits when the other words are not found')
  assert.match(seen, /"harbour group": the same 45 places as "contract"/)
  py('from fpdf import FPDF\nd=FPDF();d.set_font("Helvetica",size=11)\nfor i in range(150):\n d.add_page();d.multi_cell(0,6,f"Contract {i} "+"with many words about the lease of the hall "*7+".")\nd.output("many.pdf")')
  assert.match(await docs.view(path.join(home, 'many.pdf'), { find: 'contract' }), /NOT SHOWN: \d+ more on page/)
  assert.match(await docs.search({ pattern: 'Contract' }, home), /NOT SHOWN: \d+ more in this file/)
  assert.match(await docs.search({ pattern: 'end_date|yearly_dollars' }, home), /"dollars" 45 times, for example deals\.pdf, page 1: .*ordinary words/s)
  pass('cut lists are named as cut, and field names lead to the words of the document')
  if (keep) for (const f of ['report.docx', 'report.pdf', 'deck.pptx', 'simple.pdf']) fs.copyFileSync(path.join(home, 'out', f), path.join(keep, f))
  console.log(`${n} checks passed.`)
}
main().catch((e) => { console.error('FAIL', e); process.exitCode = 1 }).finally(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))
