'use strict'
// Issue 420: a whole report written with write into a .docx was thrown away, and the model wrote all of it once more. Now its text is kept as .md, and the next
// step is named. Without a model: a stand-in engine sends the call, and the real provider passes it on.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert'), http = require('node:http')
const app = (n) => require('../app/' + n), temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-kept-'))), dir = path.join(temp, 'project'), home = path.join(temp, 'data', 'harness')
for (const d of [path.join(dir, 'out'), path.join(home, 'storages')]) fs.mkdirSync(d, { recursive: true })
Object.assign(process.env, { DSH_HOME: home, FINALCOMMAND_KEY: 'test', FC_KEEP: path.join(temp, 'keep') })
let count = 0
const failed = [], check = (ok, what, got) => { count++; if (!ok) failed.push(what + (got === undefined ? '' : ': ' + JSON.stringify(got).slice(0, 900))) }
const { before, note, closing, kept, tagged, cut, stops } = app('text-kept.cjs'), at = (n) => path.join(dir, n)
const MORE = 'When we look up at the night sky, it appears as though we are encased in a giant bowl. The Moon and the Sun look the same size in it, although one of them is four hundred times as far away as the other one. That is why a total eclipse of the Sun can be seen from the Earth at all, and why its edge is so thin.'
// What the model of the two runs wrote: a text with a few signs of Markdown, and a page with Word tags and styles of its own.
const TEXT = `Estimating the Diameters of the Moon and the Sun\nStudent Name\nIntroduction to Astronomy\nProfessor Name\nJanuary 2, 2027\n\nEstimating the Diameters of the Moon and the Sun\n\n${MORE}\n\nMethod\n\nMaterials:\n- two sheets of paper\n- one pin\n\nD = d x 0.5 / 57.3\n\n| Body | Miles |\n|---|---|\n| Moon | 2,159 |\n\n![Measured and real](moon_chart.png)\n\nWorks Cited\n\nCourse lessons, 2027.`
const run = (s, style = '') => `<w:r><w:t${style && ` style="${style}"`}>${s}</w:t></w:r>`, para = (...a) => `<w:p>${run(...a)}</w:p>`, cell = (s) => `<w:tc>${para(s)}</w:tc>`, item = (s) => `<w:p><w:pPr><w:numPr/></w:pPr>${run(s)}</w:p>`
const WORD = `<!DOCTYPE html>\n<html xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">\n<head><meta charset="UTF-8"/></head>\n<body><w:body>\n${para('Estimating the Diameters', 'font-size: 24; font-weight: bold;')}\n${para('Name: [Your Name]', 'font-size: 16; font-style: italic;')}\n${para('Introduction', 'font-size: 18; font-weight: bold;')}\n<w:p>${run('The Moon &amp; the Sun look ')}<w:r><w:rPr><w:b/></w:rPr><w:t>equally</w:t></w:r>${run(' large. ' + MORE)}</w:p>\n<w:tbl><w:tr>${cell('Body')}${cell('Miles')}</w:tr><w:tr>${cell('Moon')}${cell('2,159')}</w:tr></w:tbl>\n![Pinhole](pinhole.png)\n${item('two sheets')}${item('one pin')}\n</w:body></body></html>`

function texts() {
  const plain = kept(TEXT)
  check(plain.ext === '.md' && plain.text.startsWith('# Estimating the Diameters of the Moon and the Sun\n\nStudent Name  \nIntroduction to Astronomy  \nProfessor Name  \nJanuary 2, 2027\n\n'), 'the title is one, and the lines of the name stay lines', plain.text.slice(0, 200))
  check(/\n## Method\n/.test(plain.text) && /\n## Works Cited\n/.test(plain.text) && !/#.*(?:Materials|D = )/.test(plain.text) && plain.text.match(/^#/gm).length === 3, 'a short line over a part is its heading, and a formula or a label is none', plain.text)
  check(['Materials:\n- two sheets of paper\n- one pin', '| Body | Miles |\n|---|---|\n| Moon | 2,159 |', '![Measured and real](moon_chart.png)'].every((s) => plain.text.includes(s)), 'lists, tables and pictures stay as they are', plain.text)
  const word = kept(WORD)
  check(word.ext === '.md' && word.text.startsWith('# Estimating the Diameters\n\nName: [Your Name]\n\n## Introduction\n\nThe Moon & the Sun look **equally** large. When'), 'Word tags become a text with its headings', word.text.slice(0, 300))
  check(word.text.includes('| Body | Miles |\n| --- | --- |\n| Moon | 2,159 |') && word.text.includes('![Pinhole](pinhole.png)') && word.text.includes('- two sheets\n- one pin') && !/[<>]/.test(word.text), 'its table, picture and list too', word.text)
  // Every word that stood there is there afterwards.
  const words = (s) => s.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').match(/[\p{L}\d]+/gu).join(' ')
  check(words(plain.text) === words(TEXT) && words(word.text) === words(WORD), 'no word is lost or changes its place')
  // Three reports of the real model: bold lines for headings, powers in small digits, and a line that leaves room for the chart.
  const BOLD = kept(`# Estimating\n\n***\n\n**Abstract**\n\n${MORE}\n\n**Introduction**\n\n${MORE}\n\n**Note:** this is one line.\n\n**Works Cited**\n\nNASA, 2027.`).text
  check(BOLD.match(/^## (?:Abstract|Introduction|Works Cited)$/gm)?.length === 3 && BOLD.includes('\n**Note:** this is one line.\n'), 'bold lines over their parts are headings', BOLD)
  const sums = kept(`<html><body><h1>Sizes</h1><p>${MORE}</p><p style="font-size: 30pt">D<sub>moon</sub> = θ × 10<sup>6</sup> km<sup>2</sup>, H<sub>2</sub>O, 10<sup>-3</sup></p></body></html>`).text
  check(sums.includes('\nD_moon = θ × 10⁶ km², H₂O, 10⁻³\n'), 'a power stays one, and a formula in large letters is no heading', sums)
  const own = `# Report\n\n## One\n${MORE}\n\nA line\nand the next one\n`, letter = `Jane Miller\n12 Lake Road\nSpringfield\n\nDear Ms. Smith,\n\n${MORE}\n\nThe second visit\n\n${MORE}\n\nSincerely,\nJane`
  check(kept(own).text === own, 'what is Markdown already is not touched', kept(own).text)
  check(!/^#/m.test(kept(letter).text) && /Jane Miller  \n12 Lake Road  \nSpringfield\n/.test(kept(letter).text) && /Sincerely,  \nJane/.test(kept(letter).text), 'a letter gets no headings and keeps its lines', kept(letter).text)
  // A web page for a Word file becomes a text as well: its title stood there twice, and the app checked the source like a page for the browser.
  const page = `<!DOCTYPE html>\n<html><head><title>Plan</title><style>h1{color:red}</style></head><body><h1>Plan</h1><p>${MORE} <em>Really</em>, see <b>below</b>.</p>\n<ol><li>First</li><li>Second<ul><li>deeper</li></ul></li></ol><ul><li>One &lt;b&gt;</li></ul><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td></td></tr></table><img alt="Both sizes" src="both sizes.png"><pre>a = 1\nb = 2</pre></body></html>`, got = kept(page)
  check(got.ext === '.md' && got.text === `# Plan\n\n${MORE} Really, see **below**.\n\n1. First\n2. Second\n   - deeper\n- One <b>\n\n| A | B |\n| --- | --- |\n| 1 |  |\n\n![Both sizes](<both sizes.png>)\n\na = 1  \nb = 2\n`, 'a web page becomes a text with everything in it', got.text)
  check(kept(page, '.pdf').ext === '.html' && kept(page, '.pdf').text === page && kept(page.replace('<pre>', '<svg></svg><pre>')).ext === '.html', 'for a PDF it stays a page, and so does one with a drawing in it')
  for (const s of ['a', '%PDF-1.4 ' + MORE + MORE, '{\\rtf1 ' + MORE + MORE, `from docx import Document\nd = Document()\nd.add_paragraph("${MORE} ${MORE}")\nd.save("a.docx")`, 'UEsDBBQABgAIAAAAIQ'.repeat(40), `<?xml version="1.0"?><data>${MORE}${MORE}</data>`, '[content of the report]']) check(kept(s) === null, 'no text to keep', s.slice(0, 40))
  for (const s of ['<w:p>'.repeat(20000), '<w:t>a '.repeat(8000), 'Ab\n\n'.repeat(20000), '<'.repeat(60000), '&amp;'.repeat(20000), 'a b '.repeat(20000)]) { const from = performance.now(); kept(s); check(performance.now() - from < 1500, 'speed', [s.slice(0, 8), performance.now() - from]) }
}
const call = (file, content, name = 'write') => ({ function: { name, arguments: JSON.stringify({ file_path: file, content }) } }), args = (c) => JSON.parse(c.function.arguments)
const ASK = 'Write a report about the Moon as a Word file', DRAWN = 'Write a Word report about the Moon with a bar chart of both diameters'
function steps() {
  const put = (file, content, ask = ASK, since = 0) => { const turn = {}, c = call(file, content); before(c, dir, turn, ask, since); const a = args(c), to = path.resolve(dir, a.file_path); if (a.file_path !== file) fs.writeFileSync(to, a.content); const said = note(turn, to); if (a.file_path !== file) fs.rmSync(to); return { to: a.file_path, content: a.content, said } }
  const pic = put('Moon Report.docx', TEXT)
  check(pic.to === 'Moon Report.md' && /^# Estim/.test(pic.content) && /Moon Report\.docx is not there yet[^]*do not write it again[^]*moon_chart\.png[^]*exactly this name[^]*convert_doc", file "Moon Report\.md" and outputPath "Moon Report\.docx"\.$/.test(pic.said), 'the text is kept, and the missing picture and the next step are named', pic)
  const bare = TEXT.replace(/!\[.*\n/, ''), chart = put('moon.docx', bare, DRAWN), none = put('moon.docx', bare)
  check(/wants a chart in it: first draw one[^]*one edit as !\[/.test(chart.said) && /again, and make no other kind of file\. Now call doc_analytics/.test(none.said), 'a chart is named only where the request wants one', [chart.said, none.said])
  check(put('out/moon.pdf', TEXT).said.endsWith('file "out/moon.md" and outputPath "out/moon.pdf".') && put('moon.doc', TEXT).said.endsWith('outputPath "moon.docx".'), 'also for a PDF in a folder, and .doc becomes .docx')
  const room = put('moon.docx', bare.replace('Works Cited', '[Insert bar chart comparing calculated vs. actual values]\n\n[Insert photo of the camera here]\n\nWorks Cited'))
  check(/leaves room for a chart: [^]*in the place of "\[Insert bar chart comparing calculated vs\. actual values\]", as !\[/.test(room.said), 'the place that the text leaves for a chart is named', room.said)
  // A photo of an experiment cannot be drawn from numbers. Its place is marked, and a chart of the numbers is still drawn.
  const PHOTOS = bare.replace('Works Cited', '![The pinhole camera setup](pinhole_camera_setup.jpg)\n\n![Projected image of the Sun](projected_sun_image.png)\n\nWorks Cited'), shots = put('moon.docx', PHOTOS, DRAWN), both = put('moon.docx', PHOTOS.replace('Works Cited', '![Comparison photo chart](size_comparison.png)\n\nWorks Cited'), DRAWN)
  check(shots.content.includes('*Photo to add here: The pinhole camera setup*\n\n*Photo to add here: Projected image of the Sun*') && !/!\[/.test(shots.content) && /No photo can be made here[^]*setup; Projected image of the Sun\)[^]*Do not draw these[^]*wants a chart in it: first draw one in one short script/.test(shots.said), 'a photo is not drawn, and its place is marked', shots)
  check(/size_comparison\.png\. First draw it/.test(both.said) && both.content.includes('](size_comparison.png)') && !/wants a chart/.test(both.said), 'a chart beside it is', both.said)
  fs.writeFileSync(at('pinhole_camera_setup.jpg'), 'x'); check(put('moon.docx', PHOTOS).content.includes('](pinhole_camera_setup.jpg)'), 'a photo that is there stays'); fs.rmSync(at('pinhole_camera_setup.jpg'))
  check(!/pptx|slides/i.test(pic.said + chart.said + none.said), 'no word of slides')
  const page = put('moon.pdf', `<html><body><h1>Plan</h1><p>${MORE}</p></body></html>`, DRAWN)
  check(page.to === 'moon.html' && /<img src="name\.png">/.test(page.said), 'a web page is kept as one', page.said)
  // What is there already, and what is none of it.
  fs.writeFileSync(at('moon.md'), 'mine'); fs.writeFileSync(at('there.docx'), 'PK')
  const mine = fs.statSync(at('moon.md')).birthtimeMs
  check(put('moon.docx', TEXT).to === 'moon_text.md' && fs.readFileSync(at('moon.md'), 'utf8') === 'mine', 'a file of the person is not written over')
  check(put('moon.docx', TEXT, ASK, mine - 1000).to === 'moon.md', 'what this job wrote before is')
  for (const [file, content, ask] of [['there.docx', TEXT], ['deck.pptx', TEXT], ['book.xlsx', TEXT], ['note.md', TEXT], ['a.docx', 'short'], ['copy of there.docx', TEXT, 'Copy there.docx to copy of there.docx']]) check(put(file, content, ask).to === file, 'stays as it was sent: ' + file)
  const c = call('a.docx', TEXT, 'edit'); before(c, dir, {}, ASK); check(args(c).file_path === 'a.docx', 'only write')
  for (const bad of [{ function: { name: 'write', arguments: '{"file_path":' } }, { function: { name: 'write', arguments: 'null' } }]) before(bad, dir, {}, ASK)
  // What cannot be kept is turned down, and the way to the file is named for its kind.
  const gate = (file, content) => app('file-access.cjs').gate({ get: () => ({ current: () => 'full-files' }) }, { name: 'write', arguments: { file_path: file, content }, agent: { session: { id: 's', header: { cwd: dir } } } }, { kind: 'allow' })
  check(/only saves plain text[^]*\.md file and turn it into \.docx with doc_analytics convert_doc/.test(gate('a.docx', 'short').reason) && /build_slides/.test(gate('a.pptx', TEXT).reason) && /build_spreadsheet/.test(gate('a.xlsx', TEXT).reason) && !/build_/.test(gate('a.docx', 'short').reason + gate('a.pdf', 'short').reason), 'the refusal names the right tool for each kind', gate('a.docx', 'short').reason)
  for (const f of ['moon.md', 'there.docx']) fs.rmSync(at(f), { force: true })
}
// The report with Word tags ran over the limit of a reply, and after 73 seconds nothing was left of it.
const LONG = `# Sizes of the Moon and the Sun\n\n## Method\n\n${MORE}\n\n${MORE}\n\n## Results\n\n| Body | Miles |\n|---|---|\n| Moon | 2,159 |\n| Sun | 864,0`
function limits() {
  const start = (file, content, n = 400) => ({ name: 'write', arguments: JSON.stringify({ file_path: file, content }).slice(0, n) })
  for (const [file, content] of [['moon.docx', WORD], ['out/moon.docx', '<?xml version="1.0"?>\n<w:document xmlns:w="http://x">' + WORD], ['moon.doc', `<html><body><h1>Plan</h1><p>${MORE}</p>`], ['moon.pdf', '<w:p><w:r>' + WORD]]) {
    const turn = {}, said = tagged(start(file, content), dir, turn)
    check(said.includes(`file_path "${file.replace(/\.\w+$/, '.md')}"`) && /plain Markdown, without any tags[^]*convert_doc/.test(said), 'tags are stopped at their first words: ' + file, said)
    check(!tagged(start(file, content), dir, turn), 'only once in a job')
  }
  fs.writeFileSync(at('there.docx'), 'PK')
  for (const [file, content] of [['moon.docx', TEXT], ['moon.md', WORD], ['moon.html', '<html><body><p>' + MORE], ['moon.pdf', '<html><body><p>' + MORE], ['there.docx', WORD]]) check(!tagged(start(file, content), dir, {}), 'is not stopped: ' + file)
  check(!tagged({ name: 'run_python', arguments: start('a.docx', WORD).arguments }, dir, {}) && !tagged(start('moon.docx', WORD, 50), dir, {}), 'nor another tool, nor a call whose text has not begun')
  // Cut in the middle of a row, an escape, a tag or a word.
  const half = (file, content, off = 0) => { const all = JSON.stringify({ file_path: file, content }), c = cut({ id: 'w', function: { name: 'write', arguments: all.slice(0, all.length - 2 - off) } }, dir, {}); return c ? args(c).content : null }
  const text = half('moon.md', LONG)
  check(stops(text) && text.includes('| Moon | 2,159 |\n\n*(The text stops here.') && !text.includes('864'), 'a text is kept up to its last whole line', text?.slice(-200))
  check(half('moon.md', LONG + '\n\nThe Sun is far away. It is 4.5 times as')?.includes('The Sun is far away.\n\n*(The text stops'), 'or sentence')
  for (let off = 0; off < 12; off++) check(stops(half('moon.md', LONG + ' \u2013 "x\\y" \n\t', off) || ''), 'wherever it is cut', off)
  const tags = half('moon.docx', WORD.replace(/<\/w:body>[^]*$/, '') + `<w:p><w:r><w:t>${MORE}</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Planet</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>Mars</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t sty`)
  check(stops(tags) && !/<w:|sty/.test(tags) && tags.includes('| Planet |') && /^# Estimating/.test(tags), 'tags become a text here too, and a table that was not finished keeps its rows', tags?.slice(-300))
  for (const [file, content] of [['there.docx', TEXT], ['moon.py', LONG], ['moon.html', LONG], ['moon.pdf', `<html><body><p>${MORE}${MORE}</p>`], ['moon.md', 'Too short. To']]) check(half(file, content) === null, 'nothing is kept of it: ' + file)
  for (const a of ['', '{', '{"file_path":"a.md"', '{"content":"' + 'a b. '.repeat(300), '[1,2', '{"file_path":"a.md","host":"pc","content":"' + 'a b. '.repeat(300)]) check(cut({ function: { name: 'write', arguments: a } }, dir, {}) === null, 'broken or half a call: ' + a.slice(0, 20))
  // What the model hears, for a text and for a Word file, and that a file with that line is not done.
  const hear = (file, content) => { const turn = {}, c = call(file, content); before(c, dir, turn, ASK); const a = args(c), to = path.resolve(dir, a.file_path); fs.writeFileSync(to, a.content); return [note(turn, to), to] }
  const [own, file] = hear('moon.md', text), [doc, other] = hear('sun.docx', text)
  check(/too long for one reply[^]*one edit of moon\.md: old_string is exactly "\*\(The text stops here[^]*still missing[^]*Then call doc_analytics[^]*outputPath "moon\.docx"/.test(own), 'the model hears where to go on', own)
  check(/sun\.docx is not there yet[^]*put your text into sun\.md\. The text was too long[^]*convert_doc/.test(doc) && !/Nothing of it is lost/.test(doc), 'also for a Word file', doc)
  const faults = (f) => app('defects.cjs').defects(f, { about: ASK }).join('\n')
  check(/breaks off at the line/.test(faults(file)) && (fs.writeFileSync(file, text.replace(/\n\*\(The text stops.*\n/, '\n| Sun | 864,000 |\n')), !/breaks off/.test(faults(file))), 'the app finds a text that breaks off, and is content once the rest is there', faults(file))
  // A text that the model writes as .md itself, for a request that wants a Word file.
  const shot = LONG.replace('## Results', '![The pinhole camera](setup.jpg)\n\n![Bar chart of both](sizes.png)\n\n## Results') + '00 |\n'
  for (const f of [file, other]) fs.rmSync(f)
  const [mine, at1] = hear('moon.md', shot)
  check(/No photo can be made here[^]*The pinhole camera[^]*not there yet: sizes\.png/.test(mine) && !/\.docx is not there yet/.test(mine) && /Do not type the text again in a script\./.test(mine) && /\*Photo to add here: The pinhole camera\*/.test(fs.readFileSync(at1, 'utf8')), 'photos that nobody can take are marked there too', mine)
  fs.rmSync(at1)
  const free = call('moon.md', shot); before(free, dir, {}, 'write a readme for my project'); check(args(free).content === shot, 'and nothing is changed where no Word or PDF file is wanted')
  fs.rmSync(at('there.docx'), { force: true })
  // Three reports of the real model. The first had no sign of a heading, a thought of its own in the middle, and pictures from addresses that it made up.
  const ONE = `Estimating the Diameters\nStudent Name: [Your Name]\nCourse: [Course Name]\n\nAbstract\n${MORE}\n\nIntroduction\nThe Celestial Sphere and Angular Measurements\n${MORE}\n\nMoon Diameter Calculation\nTo calculate the actual diameter of the Moon, we use the following equation:\n\nD_moon = (0.52 × 384,400) / 360\nD_moon = 555.2 km... wait, this calculation needs correction.\n\nExperimental Setup\nA pinhole camera was constructed using:\n1. Two sheets of paper\n\nFigure 2: Projected Solar Image\n![Projected Sun Image](https://via.placeholder.com/400x300?text=Sun)\n\n![Comparison Chart](https://example.com/c.png)\n`
  const EXP = 'Measure the Moon. Make a measurement of the image. Include photos or charts to show your experiment. Submit it as a Word/PDF file.'
  const write = (content, ask = EXP, known) => { const turn = {}, c = call('moon.md', content); before(c, dir, turn, ask, 0, known); const a = args(c); fs.writeFileSync(at('moon.md'), a.content); const said = note(turn, at('moon.md')); fs.rmSync(at('moon.md')); return [a.content, said] }
  const [first, said1] = write(ONE)
  check(['# Estimating the Diameters\n\nStudent Name: [Your Name]  \n', '\n## Abstract\n\nWhen', '\n## Introduction\n\n### The Celestial Sphere and Angular Measurements\n\nWhen', '\n## Moon Diameter Calculation\n\nTo calc', '\n## Experimental Setup\n\nA pinhole camera was constructed using:\n1. Two'].every((s) => first.includes(s)) && first.match(/^#/gm).length === 6, 'a heading right over its text is one', first)
  check(first.includes('*Photo to add here: Projected Sun Image*') && first.includes('[Insert chart: Comparison Chart]') && !/https?:/.test(first), 'made up addresses become places for a photo or a chart', first)
  check(/put # before the headings[^]*a thought of yours: "D_moon = 555\.2 km\.\.\. wait, this calculation needs correction"[^]*in the place of "\[Insert chart: Comparison Chart\]"[^]*are examples here, so say that in the answer/.test(said1), 'the model hears all of it', said1)
  const [second, said2] = write(`# R\n\n${MORE}\n\n${MORE}\n\n[Photo 1: The Celestial Sphere Diagram]\nA sphere.\n\n[Photo 3: Comparison chart of both]\n\n[Chart 1: Calculated vs. Actual]\n\n[1] NASA, 2027.\n\n[image]: a.png\n`)
  check(second.includes('*Photo to add here: The Celestial Sphere Diagram*\nA sphere.') && second.includes('[Photo 3: Comparison chart of both]') && second.includes('\n[1] NASA') && second.includes('\n[image]: a.png') && /in the place of "\[Chart 1: Calculated vs\. Actual\]"/.test(said2), 'places in brackets are seen, too', [second, said2])
  const real = `# R\n\n${MORE}\n\n${MORE}\n\n![Pinhole camera](https://upload.example.org/camera.png)\n`
  check(write(real, EXP, (a) => a.includes('upload.example.org'))[0] === real && !write(real)[0].includes('http'), 'an address that was found stays as it is')
  // What is no heading, and what stays as it was sent.
  const WRAPPED = ('The Moon and the Sun look the same size in the sky, although one of\nThem is much farther away than the other one, as we have seen now.\n\n').repeat(8)
  for (const s of [`# R\n\n${WRAPPED}`, WRAPPED, `# R\n\n${MORE}\n\n${MORE}\n\nDear Ms. Smith,\nThank You\nWe look forward to seeing you at the meeting in the next week.\n`]) check((write(s)[0].match(/^#/gm) || []).length === (s.startsWith('#') ? 1 : 0), 'no heading is made up', write(s)[0].slice(0, 300))
  check(write(ONE, EXP + ' Save the notes as moon.md as well.')[0] === ONE && write(ONE, 'write a readme for my project')[0] === ONE, 'a .md file that is wanted stays as it is')
  check(/outputPath "sky\.pdf"/.test(write(real, 'Write a report about the Moon and save it as sky.pdf')[1]), 'the name of the request counts', write(real, 'Write a report about the Moon and save it as sky.pdf')[1])
  check(!/examples here/.test(write(real, 'Write a report about the Moon as a PDF')[1]), 'measured values are named only where the request is about them')
}
// The gate itself: what it asks for, and what it lets through.
// What only the person can add, and a report that comes as JSON.
function honest() {
  const ask = 'About this Project\nEstimate the diameter of the Moon. Use your experiment to make measurements, and include pictures of your experiment.\n\nWrite the report for me as a Word document.'
  const report = (q = ask) => { const turn = {}, c = call('lab.md', `# Moon\n\n${MORE}\n\nThe measured image was 9.3 mm wide at 1.0 m.\n\n![My setup](setup.jpg)\n\n${MORE}`); fs.rmSync(at('lab.md'), { force: true }); before(c, dir, turn, q); fs.writeFileSync(at('lab.md'), args(c).content); return turn }
  const turn = report(), silent = closing(turn, 'Your report is ready.')
  check(/nobody has measured the values that lab\.md gives as measured\. They are examples/.test(silent) && /one photo is still to be added to lab\.md: My setup\./.test(silent), 'the app says what the answer leaves out', silent)
  check(!closing(turn, 'Ready. The measured values are only examples. A photo of your setup is still missing.') && !closing(turn, '') && !closing({}, 'Ready.') && !closing(undefined, 'Ready.'), 'and nothing where the answer says it, or where there is no report')
  check(!/measured/.test(closing(turn, 'Replace the values with your own measurements.')) && !/photo/.test(closing(turn, 'Ready. Please insert your own photos.')), 'only the part that is missing', [closing(turn, 'Replace the values with your own measurements.')])
  check(!/measured/.test(closing(turn, 'Ready.', [{ role: 'assistant', tool_calls: [{ function: { name: 'read', arguments: '{"file":"values.csv"}' } }] }])), 'values that were read are not made up')
  for (const q of ['I measured 9.3 mm at 1.0 m in my experiment. Write a report about it as a Word document.', 'Write a report about the Michelson experiment as a Word document.', 'Write a report about the experiments of Galileo, with my measurements, as a Word document.']) check(!/measured/.test(closing(report(q), 'Ready.')), 'nobody is asked to measure: ' + q)
  // The rest of the text comes with edit, or the same file once more.
  const again = report(), edit = (b, a = {}) => { const c = { id: 'e', type: 'function', function: { name: 'edit', arguments: JSON.stringify({ file_path: 'lab.md', old_string: 'x', new_string: b, ...a }) } }; before(c, dir, again, ask); return args(c).new_string }
  fs.writeFileSync(at('there.png'), 'x')
  check(edit('Text.\n\n![The Sun on paper](sun.jpg)\n\n![Chart](chart.png)') === 'Text.\n\n*Photo to add here: The Sun on paper*\n\n![Chart](chart.png)' && edit('![Photo](there.png)') === '![Photo](there.png)' && edit('![A](a.jpg)', { file_path: 'there.docx' }) === '![A](a.jpg)', 'a photo that nobody has taken is no link in an edit either', edit('![The Sun on paper](sun.jpg)'))
  const once = call('lab.md', '# Moon\n\n![My setup](setup.jpg)'); before(once, dir, again, ask)
  check(/Photo to add here: My setup/.test(args(once).content), 'nor where the file is written again', args(once).content)
  const JSONED = '{"document": {"title": "Estimating the Diameters of the Moon and the Sun", "sections": [{"heading": "Introduction"', start = (file, content, q = ask) => tagged({ name: 'write', arguments: JSON.stringify({ file_path: file, content }) }, dir, {}, q)
  check(/report is not written as JSON[^]*file_path "moon\.md"[^]*makes the Word or PDF file of it/.test(start('moon.md', JSONED)) && /not written as JSON[^]*makes moon\.docx of it/.test(start('moon.docx', JSONED)) && start('moon.docx', { document: { title: 'Estimating the Diameters of the Moon' } }), 'a report in JSON is stopped', start('moon.md', JSONED))
  for (const [file, text, q] of [['moon.json', JSONED], ['moon.md', JSONED, 'Write a Word document that shows the JSON of the request.'], ['notes.md', JSONED, 'Write notes.md'], ['moon.md', '{{title}} is the first field of this template, and the rest of it comes here.'], ['moon.md', `# Moon\n\n${MORE} {"a": 1}`]]) check(!start(file, text, q), 'is not stopped: ' + file + ' ' + text.slice(0, 20))
}
async function gates() {
  const { gate } = app('tool-gate.cjs'), S = { type: 'string' }, tools = [['write', { file_path: S, content: S }], ['run_python', { code: S }], ['edit', { file_path: S, old_string: S, new_string: S }]].map(([name, properties]) => ({ type: 'function', function: { name, parameters: { type: 'object', properties } } }))
  const line = (c) => 'data: ' + JSON.stringify({ choices: [{ index: 0, ...c }] }) + '\n\n', tool = (name, a, finish = 'tool_calls') => ({ choices: [{ finish_reason: finish, message: { tool_calls: [{ id: 'n' + ++count, type: 'function', function: { name, arguments: typeof a === 'string' ? a : JSON.stringify(a) } }] } }] })
  const run = async (name, raw, finish, back) => {
    let sent = 0, asked = []
    const turn = {}, stream = (async function* () { for (const [i, part] of raw.match(/[^]{1,40}/g).entries()) { sent += part.length; yield Buffer.from(line({ delta: { tool_calls: [{ index: 0, ...(!i && { id: 'w1', type: 'function' }), function: { ...(!i && { name }), arguments: part } }] } })) } yield Buffer.from(line({ delta: {}, finish_reason: finish }) + 'data: [DONE]\n\n') })()
    let out = ''
    for await (const x of gate(stream, { tools, current: () => true, seen: new Set(), tagged: (f) => tagged(f, dir, turn), cut: (c) => cut(c, dir, turn), retry: async (n, why, detail) => { asked.push([n, why, detail]); return back } })) out += x
    const packets = [...out.matchAll(/^data: (\{.*)$/gm)].map((m) => JSON.parse(m[1]).choices?.[0]?.delta || {})
    return { sent, asked, calls: packets.flatMap((d) => d.tool_calls || []).map((c) => [c.function.name, JSON.parse(c.function.arguments)]), text: packets.map((d) => d.content || '').join('') }
  }
  const raw = (file, content) => JSON.stringify({ file_path: file, content }), md = { file_path: 'moon.md', content: LONG }
  const tags = await run('write', raw('moon.docx', WORD + WORD.repeat(20)), 'tool_calls', tool('write', md))
  check(tags.sent < 1000 && tags.asked.length === 1 && /plain Markdown/.test(tags.asked[0][2]) && tags.calls[0]?.[1].content === LONG, 'a report in Word tags ends after its first words, and the text comes', [tags.sent, tags.asked, tags.calls])
  const long = await run('write', raw('moon.md', LONG + LONG).slice(0, -2), 'length', null)
  check(!long.asked.length && long.calls.length === 1 && stops(long.calls[0][1].content) && !long.text, 'a text that fills the reply is saved and not asked for again', [long.asked, long.calls, long.text])
  const other = await run('run_python', '{"code":"' + 'print(1) '.repeat(200), 'length', tool('write', md))
  check(other.asked.length === 1 && other.calls[0]?.[0] === 'write', 'a script that was too long may become another step', [other.asked, other.calls, other.text])
  const twice = await run('run_python', '{"code":"' + 'print(1) '.repeat(200), 'length', tool('write', raw('moon.md', LONG + LONG).slice(0, -2), 'length'))
  check(stops(twice.calls[0]?.[1].content || ''), 'also where the second reply is cut off', twice.calls)
  const gone = await run('run_python', '{"code":"' + 'print(1) '.repeat(200), 'length', null)
  check(!gone.calls.length && /too long for one reply, so nothing was saved/.test(gone.text), 'with nothing to keep the person hears so', gone.text)
}
// One whole step: the engine sends the call, the chat gets the other file, and the next step hears why.
let server, bridge
async function whole() {
  const { Bridge } = app('provider.cjs'), { Engine } = app('engine.cjs'), sent = [], text = (m) => (typeof m.content === 'string' ? m.content : (m.content || []).map((p) => p.text || '').join('\n')), line = (c) => 'data: ' + JSON.stringify({ choices: [{ index: 0, ...c }] }) + '\n\n'
  let answer = { name: 'write', text: JSON.stringify({ file_path: 'Moon Report.docx', content: TEXT }) }
  server = http.createServer(async (q, r) => { let all = ''; for await (const x of q) all += x; sent.push(JSON.parse(all)); r.writeHead(200, { 'content-type': 'text/event-stream' }).end((answer.text ? answer.text.match(/[^]{1,40}/g).map((part, i) => ({ tool_calls: [{ index: 0, ...(!i && { id: 'w1', type: 'function' }), function: { ...(!i && { name: answer.name }), arguments: part } }] })) : [{ content: answer }]).map((delta) => line({ delta })).join('') + line({ delta: {}, finish_reason: answer.text ? 'tool_calls' : 'stop' }) + 'data: [DONE]\n\n') })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const eng = new Engine(() => {}, () => false)
  Object.assign(eng, { url: 'http://127.0.0.1:' + server.address().port, load: async () => {}, state: { ctx: 32768, loaded: true, capabilities: { hasThink: true } } })
  eng.json = async (u, b) => (u === '/apply-template' ? { prompt: b.messages.map(text).join('\n') } : u === '/tokenize' ? { tokens: { length: Math.ceil(b.content.length / 4) } } : { choices: [{ finish_reason: 'stop', message: { content: 'OK' } }] })
  bridge = new Bridge(eng, () => ({ mode: 'work', quant: 'auto', backend: 'auto', ctx: 32768, level: 0, max: 8192, idle: 10 }), home, dir)
  await bridge.listen()
  const post = (route, body = '') => fetch(`http://127.0.0.1:${bridge.port}${route}`, { method: 'POST', headers: { authorization: 'Bearer ' + bridge.token, 'x-fc-session': 'kept1' }, body })
  const tools = ['read', 'run_python', 'write', 'edit', 'doc_analytics'].map((name) => ({ type: 'function', function: { name, description: name, parameters: { type: 'object', properties: { file: { type: 'string' } } } } }))
  const events = [{ type: 'turn/start', data: { turn: 1 } }, { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: DRAWN }] } }], session = { seq: 2, eventAt: (i) => events[i], surface: { nodes: [1] } }, done = []
  await (await post('/event/start')).text()
  const go = async (n) => { const { frame } = app('session-context.cjs').project(session, [], { turn: 1, step: n }); if (frame) Object.assign(frame, { access: 'full', cwd: dir }); return (await post('/v1/chat/completions', JSON.stringify({ model: 'local', stream: true, tools, messages: [{ role: 'system', content: 'You help.' }, { role: 'user', content: [{ type: 'text', text: DRAWN }] }, ...done], ...(frame && { fc_session: frame }) }))).text() }
  const heard = await go(1), got = [...heard.matchAll(/^data: (\{.*)$/gm)].flatMap((m) => JSON.parse(m[1]).choices?.[0]?.delta?.tool_calls || []), all = got.map((c) => c.function?.arguments || '').join('')
  let a = {}; try { a = JSON.parse(all) } catch {}
  check(a.file_path === 'Moon Report.md' && /^# Estimating/.test(a.content || ''), 'the chat gets the call for the .md file', heard.slice(0, 600))
  if (a.content) fs.writeFileSync(at(a.file_path), a.content)
  done.push({ role: 'assistant', content: '', tool_calls: [{ id: got[0]?.id || 'w1', type: 'function', function: { name: 'write', arguments: all } }] }, { role: 'tool', tool_call_id: got[0]?.id || 'w1', content: 'Wrote Moon Report.md' })
  answer = 'Fine.'
  await go(2)
  const heardNext = sent.at(-1).messages.filter((m) => m.role === 'tool').map(text).join('\n')
  check(/Moon Report\.docx is not there yet[^]*moon_chart\.png[^]*convert_doc/.test(heardNext), 'the next step hears where the text is and what comes next', heardNext || sent.length)
  await go(3)
  check((sent.at(-1).messages.filter((m) => m.role === 'tool').map(text).join('\n').match(/do not write it again/g) || []).length === 1, 'it is said once and stays there', sent.at(-1).messages.filter((m) => m.role === 'tool').map(text))
  // The same way for a report that begins with tags: the real provider asks for the text.
  const json = eng.json, asks = []
  eng.json = async (u, b) => { if (u !== '/v1/chat/completions' || !/plain Markdown/.test(text(b.messages.at(-1)))) return json(u, b); asks.push(text(b.messages.at(-1))); return { choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [{ id: 'm1', type: 'function', function: { name: 'write', arguments: JSON.stringify({ file_path: 'Sun.md', content: TEXT }) } }] } }] } }
  answer = { name: 'write', text: JSON.stringify({ file_path: 'Sun.docx', content: WORD }) }
  const next = await go(4)
  check(asks.length === 1 && /file_path \\?"Sun\.md\\?"/.test(next.replaceAll('\\"', '"').replaceAll('"file_path":', 'file_path ')) && !/w:body/.test(next), 'tags never reach the chat', [asks, next.slice(0, 500)])
  // And the answer says which photo is missing, where the model does not.
  fs.writeFileSync(at('Sun.md'), TEXT + '\n\n*Photo to add here: The pinhole in the paper*\n')
  answer = 'The report is ready.'
  const end = [...(await go(5)).matchAll(/^data: (\{.*)$/gm)].map((m) => JSON.parse(m[1]).choices?.[0]?.delta?.content || '').join('')
  check(/The report is ready\.[^]*Checked by the app:[^]*one photo is still to be added to Sun\.md: The pinhole in the paper/.test(end), 'the answer names the missing photo', end.slice(0, 700))
}
Promise.resolve().then(texts).then(steps).then(limits).then(honest).then(gates).then(whole).then(() => {
  assert.equal(failed.length, 0, failed.length + ' of ' + count + ' failed:\n' + failed.join('\n'))
  console.log(count + ' checks of a text that was written into a Word or PDF file passed.')
}).catch((e) => { console.error(e.stack || e); process.exitCode = 1 }).finally(() => {
  bridge?.close(); server?.close(); server?.closeAllConnections()
  try { app('memory-db.cjs').openDb(':memory:') } catch {}
  setTimeout(() => { try { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch {} process.exit() }, 200)
})
