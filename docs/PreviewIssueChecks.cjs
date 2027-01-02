'use strict'
// Reported on 25 December 2026: documents beside the chat, cards for finished files, slides with too much text,
// PDFs with words over each other, and "a word resume". Every rule is tried on what was reported and on what has to stay as it was.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), { execFile } = require('node:child_process')
const root = path.join(__dirname, '..'), app = (f) => require(path.join(root, 'app', f)), python = path.join(root, 'runtime', 'python', 'python.exe')
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-preview-'))), at = (f) => path.join(home, f)
process.on('exit', () => { try { fs.rmSync(home, { recursive: true, force: true }) } catch {} })
const run = (args, more = {}) => new Promise((ok, no) => execFile(python, args, { cwd: home, windowsHide: true, maxBuffer: 6e7, encoding: 'utf8', ...more }, (e, out, err) => (e ? no(Error(err || e.message)) : ok(out))))
const pass = (name) => console.log('PASS ' + name)

const MAKE = String.raw`
from pptx import Presentation
from pptx.util import Inches
import copy
def deck(name, titles, table=False):
    p = Presentation()
    for t in titles:
        s = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = t; s.placeholders[1].text_frame.text = "About " + t
    if table: s.shapes.add_table(2, 2, Inches(1), Inches(4), Inches(6), Inches(1)).table.cell(0, 0).text = "Year"
    s.notes_slide.notes_text_frame.text = "Say hello first"
    ids = p.slides._sldIdLst; return p, ids
p, ids = deck("moved", ["One", "Two", "Three", "Four"], True)
# The last slide is now the first one, and "Two" was taken out. Its file still lies in the deck.
ids.insert(0, ids[3]); ids.remove(ids[2]); p.save("moved.pptx")
import docx, sys
from docx.oxml.ns import qn
from PIL import Image
d = docx.Document(); d.add_heading('Photos', 1); [d.add_page_break() for _ in range(2)]; d.save('photos.docx')
# A letter whose picture lies on a server. Its sender would see who opens it.
Image.new("RGB", (40, 40), "blue").save("dot.png"); p = Presentation(); p.slides.add_slide(p.slide_layouts[6]).shapes.add_picture("dot.png", 0, 0); p.save("photo.pptx"); d = docx.Document(); d.add_paragraph("Dear reader"); d.add_picture("dot.png"); b = d.element.xpath("//a:blip")[0]
b.set(qn("r:link"), d.part.relate_to(sys.argv[1] + "/seen.png", docx.opc.constants.RELATIONSHIP_TYPE.IMAGE, is_external=True)); del b.attrib[qn("r:embed")]; d.save("linked.docx")
# The design names a font that nobody has, and one that everybody has.
import re
for name, font in (("nofont.docx", b"Nowhere Sans"), ("arial.docx", b"Arial")):
    d = docx.Document(); p = d.add_paragraph("Dear reader, "); p.add_run("this is bold").bold = True
    t = next(r.target_part for r in d.part.rels.values() if r.reltype.endswith("/theme")); t._blob = re.sub(rb'<a:latin typeface="[^"]+"', b'<a:latin typeface="%s"' % font, t._blob); d.save(name)
import openpyxl
from openpyxl.chart import BarChart, Reference
w = openpyxl.Workbook(); s = w.active; [s.append(r) for r in [["Month", "Cost"], ["Jan", 3], ["Feb", 5]]]; w.save("plain.xlsx")
c = BarChart(); c.add_data(Reference(s, min_col=2, min_row=1, max_row=3), titles_from_data=True); s.add_chart(c, "E2"); w.save("chart.xlsx")
from fpdf import FPDF
def pdf(name):
    p = FPDF(); p.set_font("Helvetica", size=11); p.add_page(); p.name = name; return p
rows = [("14:02", "Doors open", "Anna"), ("14:30", "Welcome talk by the head of the neighbourhood association", "Bernd Mueller")]
p = pdf("heading.pdf"); p.text(10, 30, "Timeline"); p.set_xy(10, 26); [p.cell(30, 6, a) for a in ("14:02", "Doors open")]; p.output(p.name)
p = pdf("cells.pdf"); [(p.cell(25, 8, a, border=1), p.cell(60, 8, b, border=1), p.cell(40, 8, c, border=1), p.ln()) for a, b, c in rows]; p.output(p.name)
p = pdf("wide.pdf"); [p.cell(38, 8, x, border=1) for x in ("Task", "Owner", "Start", "End", "Status", "Budget", "Comment")]; p.output(p.name)
p = pdf("table.pdf")
with p.table(col_widths=(20, 100, 40)) as t:
    for r in rows: q = t.row(); [q.cell(x) for x in r]
p.output(p.name)
p = pdf("watermark.pdf"); p.set_font("Helvetica", "B", 110); p.set_text_color(230, 230, 230); p.text(20, 60, "SAMPLE"); p.set_text_color(0, 0, 0); p.set_font("Helvetica", size=11)
p.set_xy(10, 10); p.multi_cell(0, 6, "The committee reviewed the plan and agreed on it. " * 40); p.output(p.name)
p = pdf("form.pdf"); p.text(20, 30, "Name: ______________________"); p.text(36, 29.5, "Clara Schumann"); p.set_font("Helvetica", size=30); p.text(20.6, 60.6, "Festival"); p.text(20, 60, "Festival"); p.output(p.name)
from pypdf import PdfWriter
chrome = "Mozilla/5.0 (Windows NT 10.0) %sChrome/159.0.0.0 Safari/537.36"
for name, by in {"own.pdf": {}, "site.pdf": {"/Producer": "Skia/PDF m159", "/Creator": chrome % ""}, "page.pdf": {"/Producer": "Skia/PDF m159", "/Creator": chrome % "Headless"}, "chart.pdf": {"/Producer": "Matplotlib pdf backend v3.11"}}.items():
    w = PdfWriter(); w.append("cells.pdf"); w.add_metadata(by); w.write(name)
p = pdf("pale.pdf"); p.set_font("Helvetica", size=24); p.set_text_color(215, 215, 215); p.text(12, 22, "SAMPLE COPY"); p.set_text_color(0, 0, 0); p.set_font("Helvetica", size=11); p.set_xy(10, 16); p.multi_cell(0, 5, "This agreement is made between the two parties. " * 6)
p.set_font("Helvetica", size=30); [p.text(20 + p.get_string_width(a), 90, b) for a, b in (("", "Festival"), ("", "Fest"), ("Fest", "ival"))]; p.output(p.name)
p = pdf("marks.pdf"); p.multi_cell(0, 6, "**Marketing ROI Report**\n\n## **Executive Summary**\n| Channel | ROAS |\n|--------|-------|\n| Email | 4.2 |\n**Total revenue for all of the channels together: $12,400 in the month of January, and $9,100 in the month before it**", new_x="LMARGIN", new_y="NEXT"); p.output(p.name)
p = pdf("marks2.pdf"); p.multi_cell(0, 6, "All is well."); p.add_page(); p.multi_cell(0, 6, "## Risks"); p.output(p.name)
p = pdf("signs.pdf"); p.multi_cell(0, 6, "# Item | Price\n#1 in town, ** see below, 2 ** 3 and 4**2\nTotal** 14 and net** 12\n** p < 0.05\n**** 4242\n| a | b |\n---\nC## is no note, a|--|b", new_x="LMARGIN", new_y="NEXT"); p.output(p.name)
`

// Builds a deck in every look and says which look is found in it and how well its palest text can be read.
const LOOKS = String.raw`
import sys, json; sys.path.insert(0, sys.argv[1]); import fc_office
from pptx import Presentation
light = lambda c: sum(w * (v / 3294.6 if v < 11 else ((v / 255 + 0.055) / 1.055) ** 2.4) for w, v in zip((0.2126, 0.7152, 0.0722), c)) + 0.05
out = {}
for name in fc_office.LOOKS:
    fc_office.slides({"outputPath": "look.pptx", "look": name, "slides": [{"title": "Mars"}, {"title": "Facts", "subtitle": "In short", "bullets": ["Red"]}]}, ".")
    s = Presentation("look.pptx").slides[1]; paper = light(s.background.fill.fore_color.rgb if s.background.fill.type == 1 else (255, 255, 255))
    inks = [light(r.font.color.rgb) for h in s.shapes if h.has_text_frame for p in h.text_frame.paragraphs for r in p.runs]
    out[name] = [fc_office._look("look.pptx"), min(max(i, paper) / min(i, paper) for i in inks)]
print(json.dumps(out))
`

async function pages() {
  const page = (f) => run(['-I', path.join(root, 'app', 'document_page.py'), at(f)], { env: { ...process.env, FC_PAGE_CACHE: at('cache') } })
  const words = "import sys; sys.path.insert(0, sys.argv[1]); import document_page as d; d.drawn = lambda *a: []; sys.stdout.buffer.write(d.page(sys.argv[2]).encode())"
  const few = words.replace('d.drawn = lambda *a: []', 'd.LEAVES = 2'), other = (code, f) => run(['-I', '-c', code, path.join(root, 'app'), at(f)], { env: { ...process.env, FC_PAGE_CACHE: at('cache' + f + code.length) } })
  const [deck, bare, plain, chart, two, letter, linked, nofont, arial, photo] = await Promise.all([page('moved.pptx'), other(words, 'moved.pptx'), page('plain.xlsx'), page('chart.xlsx'), other(few, 'moved.pptx'), other(few, 'photos.docx'), page('linked.docx'), page('nofont.docx'), page('arial.docx'), page('photo.pptx')])
  const titles = (html) => [...html.matchAll(/<p>(One|Two|Three|Four)<\/p>/g)].map((m) => m[1]).join()
  assert.equal((deck.match(/<img src='data:image\//g) || []).length, 3, 'A picture of every slide'); assert.equal(titles(deck), 'Four,One,Three', 'In the order in which they are shown')
  assert.match(deck, /<nav class='step'>[^]*1 \/ 3/); assert.match(deck, /Speaker notes: Say hello first/); assert.match(deck, /Year/); assert.doesNotMatch(deck, /\{[0-9A-F]{8}-/)
  assert.match(bare, /Only the words of this file are shown here/); assert.match(bare, /Four[^]*One[^]*Three/); assert.doesNotMatch(bare, /<img|class='step'/)
  // A long deck or document is drawn from its beginning, and that is said.
  for (const [html, note] of [[two, /From slide 3 on, only the words are shown here\.[^]*<h2>Slide 3<\/h2><pre>Three/], [letter, /No more than 2 pages are shown here\.[^]*<h1>Photos<\/h1>/]]) { assert.equal((html.match(/<img src='data:image\//g) || []).length, 2); assert.match(html, note) }
  assert.match(photo, /<img src='data:image/, 'A slide without a word is still a slide')
  assert.match(chart, /The chart of this file is not shown here, only in Excel\./); assert.doesNotMatch(plain, /not shown here/)
  assert.match(plain, /type='search'[^]*<select/)
  assert.match(linked, /Dear reader[^]*<img/); assert.deepEqual(asked, [], 'A document fetches nothing')
  const picture = (html) => html.match(/<img src='[^']+'/)[0]; assert.ok(picture(nofont) === picture(arial), 'A font that is not here gets a plain one in its place')
  // "Slide 1" is the same slide for the model that reads the deck and for the one that changes it.
  const docs = app('document-search.cjs'), list = (await docs.parts(at('moved.pptx'))).list
  assert.match(JSON.stringify(list), /slide 1[^]*Four[^]*slide 2[^]*One[^]*slide 3[^]*Three/); assert.doesNotMatch(JSON.stringify(list), /Two|slide 4/)
  await app('office-edit.cjs').apply(at('moved.pptx'), { old: 'About One', new: 'About the first' })
  assert.match(JSON.stringify((await docs.parts(at('moved.pptx'))).list), /slide 2[^]*About the first/)
  pass('slides are shown with their design and in their order, and a workbook says which charts are left out')
}

function pdfs() {
  const { defects } = app('defects.cjs'), said = (f) => defects(at(f)).join(' ')
  assert.match(said('heading.pdf'), /words printed over each other on page 1: "Timeline" and "14:02"/)
  assert.match(said('cells.pdf'), /"neighbourhood" and "Bernd"[^]*multi_cell[^]*convert_doc/); assert.match(said('wide.pdf'), /words beyond the edge of page 1[^]*"Comment"/)
  assert.match(said('page.pdf'), /"neighbourhood" and "Bernd"/); assert.match(said('chart.pdf'), /Give each text its own place$/)
  for (const f of ['table.pdf', 'watermark.pdf', 'form.pdf', 'own.pdf', 'site.pdf', 'pale.pdf']) assert.equal(said(f), '', f)
  // 415: a script that prints a Markdown text as it is. Word files and slides were looked at for that, and a PDF was not.
  const fresh = (f, asked = 'a 1 page pdf summary for my boss') => defects(at(f), { asked, fresh: true }).join(' ')
  assert.match(fresh('marks.pdf'), /shows the marks of a text file to the reader on page 1, such as "\*\*Marketing ROI Report\*\*" and 3 more\. fpdf prints[^]*convert_doc/); assert.match(fresh('marks2.pdf'), /on page 2, such as "## Risks"\. fpdf/)
  assert.equal(said('marks.pdf'), '', 'A PDF of the person is left alone'); assert.equal(fresh('marks.pdf', 'a pdf cheat sheet for markdown'), '', 'Marks that are wanted stay')
  for (const f of ['signs.pdf', 'table.pdf', 'page.pdf', 'chart.pdf']) assert.doesNotMatch(fresh(f), /marks of a text file/, f)
  const from = Date.now(); for (let i = 0; i < 40; i++) said('cells.pdf'); assert.ok(Date.now() - from < 400, 'One look at each version of a file is enough')
  fs.writeFileSync(at('cut.pdf'), fs.readFileSync(at('table.pdf')).subarray(0, 700)); assert.match(said('cut.pdf'), /broken PDF/)
  pass('a PDF with words over each other or beyond its edge is said, and a tidy one is left alone')
}

// What a person says about the colors of a deck, and what is no wish for other ones.
const WISHES = {
  other: ['clean up the layout and make the colors look more professional', 'change the colors', 'use a different theme', "i don't really like the colors", 'the colors are too dark', 'looks kinda plain, make it look more modern', 'a more professional and modern look please', 'make the colours less boring', 'the blue is boring, use other colors',
    'make it more colorful', 'make the colors nicer and add a picture on slide 2', 'dont change the text, only the colors', 'keep the text and change the colors', 'redesign the deck', 'add some color', 'use colors that match our brand', 'can you make this look better', 'the design is boring', 'it doesnt look very professional', 'spice up the slides',
    'change the blue color to something else', 'i dont like the blue', 'less blue please', 'use another color than blue', 'can we get a cleaner look', 'make the slides look good', "I don't want a dark theme", 'no blue please', 'the blue theme is boring', 'make it look more proffesional', 'do something about the colors',
    "please don't make it blue", 'the dark background is hard to read', 'get rid of the dark theme', 'the purple theme does not fit our brand', 'why is it so dark', "i'm not happy with the design", 'turn off dark mode', 'the dark theme has to go', 'the dark theme is too gloomy', 'everything looks great but the colors are ugly', 'change the look of my pitch deck', 'tone down the colors', 'the colors are off', "it's ugly"],
  'dark green': ['make it green', 'change the theme to dark green', 'make the slides green please', 'what about green?', 'green please', 'change the blue theme to green', 'can you make it green instead of blue', 'use green as the main color', 'use green instead', 'replace the blue with green', 'make a deck about mars in green', 'make mars.pptx green', 'make our pitch deck green', 'now rebuild my pitch.pptx with doc_analytics in green', 'do it again in green', 'use green for the titles', 'titles in green please', 'green would be nicer', 'use a green and white theme', 'the blue is ugly, use green', 'not blue but green please', 'i wanted green, not blue'], dark: ['make it dark', 'make it a bit darker', 'black background with white text', 'use a dark theme', 'with a dark blue background', 'a dark presentation about the moon'],
  navy: ['make the slides blue', 'a dark blue theme', 'with a white background', 'make the background white', 'our colors are blue and yellow', 'change the background from dark to white', 'change the colors back', 'make it light again'], 'dark gray': ['make it black and white', 'use gray tones', 'make the titles black'],
  teal: ['teal accents'], burgundy: ['a burgundy theme', 'i dont like that green, use something warmer'], red: ['make the colors red', 'change the color of the title to red'], purple: ['change the color to purple'], orange: ['orange theme'], pink: ['make it pink'], brown: ['brown tones please'],
  '': ['make me a quick 5 slide presentation about mars exploration', 'make a deck about the red planet', 'a presentation about green energy', 'explain dark matter in 6 slides', 'highlight the totals in green.', 'add a slide about different design patterns', 'take a look at the file and add more slides', 'look at the losses in red',
    'make it sound more professional', 'i like the colors, now add a slide about the moons', "don't change the colors, just add a slide", 'leave the design as it is and add a slide', 'use different colors for each bar in the chart', 'same colors as before but 8 slides', 'add more slides about color theory', 'a new design for the bridge was chosen, add that on slide 4',
    'rewrite it in a more formal style', 'make the tone more formal', 'make it better', 'add a color chart', 'add a background image', 'looks good, thanks', 'perfect, i like the design', 'change the red panda slide', 'a deck about the white house', 'add a slide comparing red and white wine', 'make a 10 slide deck about the design of bridges', 'use the data in blue.csv', 'add more about color theory',
    'I like the colors, add more slides about the moons', "don't change the text or the colors, just add a picture to slide 2", 'add a slide about why mars looks red', 'make the losses red', 'add a picture with a white background', 'i love the new design, add a slide about the crew', 'the colors look better now', 'keep the text and the colors',
    "you don't have to change the colors", "i don't want different colors, just shorter text", 'change the text but not the colors', 'slide 2 looks bad', 'the background slide has too much text', 'the picture on slide 2 is too dark', 'change the chart color to green', 'replace the word blue with red', 'change the title of slide 2 to Blue Planet',
    'the table is hard to read', 'fix the slides', 'did you change the colors?', 'the colors are much nicer now, thanks. add page numbers', 'looks more professional now, add a slide about costs', 'it looks too crowded, use less text', 'make it sound warmer and friendlier', 'the style is too formal', 'make the key numbers in red', 'use green for the losses', 'add a green energy slide', 'the titles are too long', 'make the deck shorter and save it as green.pptx'],
}
async function colors() {
  const { save, since } = app('wish.cjs'), { look, count, over } = app('deck-wish.cjs'), { docAnalytics } = app('pro-workbench.cjs'), folder = at('decks'), other = WISHES.other[0]; fs.mkdirSync(folder)
  for (const [name, list] of Object.entries(WISHES)) for (const s of list) assert.equal(look(s), name, s)
  // 171: two colors, or the codes of a brand. The second one was lost, and "forest green and gold" gave an orange deck.
  const { tints, dark } = app('deck-tints.cjs'), pair = (s) => { const t = tints(s); return t && [t.look, t.second].filter(Boolean).join(' ') }
  for (const [s, want] of [['Make a 5-slide investor pitch deck in PowerPoint for a neighborhood solar microgrid startup using deep forest green and warm gold colors.', 'dark green C9A227'], ['navy and gold theme', 'navy C9A227'], ['gold and navy palette', 'navy C9A227'], ['use black and yellow colors', 'dark E3B505'], ['colors: teal with coral accents', 'teal F0725C'], ['slides in blue and orange for my team', 'navy E07A1F'], ['use navy blue, white and gold', 'navy C9A227'], ['purple and white slides', 'purple'], ['our brand colors are #0b3d2e and #C9A227', '#0B3D2E C9A227'], ['cream and brown style', 'brown E9D8A6'],
    ['a presentation about gold and silver medals', null], ['a deck on red and blue teams in security', null], ['a deck about green energy and blue water', null], ['make a deck about bees, black and yellow', null], ['5 slides on the history of black and white photography', null], ['use blue for the title and red for losses', null], ['not blue and green colors, something else', null], ['the blue and green lines in the chart are wrong', null], ['add issue #123456 to slide 2', null], ['make it teal', null]]) assert.equal(pair(s), want, s)
  for (const s of ['colors #FFE066 and #FFF3BF', 'theme #7FD1AE', 'soft mint and cream colors', 'gold and silver palette']) { const t = tints(s); assert.ok(/^#/.test(t.look) && dark(t.look.slice(1)), `${s}: titles in ${t.look} can be read`) }
  const two = at('tints'); fs.mkdirSync(two); const deck = [{ title: 'Solar', subtitle: 'For the street' }, { title: 'Costs', bullets: ['Panels first', 'Storage later'] }, { title: 'Payback', bullets: ['4.2 years'] }], drawn = (slides, ask) => docAnalytics({ action: 'build_slides', outputPath: 'solar.pptx', slides }, two, undefined, { ask })
  const held = async () => JSON.parse(await run(['-c', "import sys, json, zipfile, re; sys.path.insert(0, sys.argv[1]); import fc_office; z = zipfile.ZipFile(sys.argv[2]); print(json.dumps([fc_office._look(sys.argv[2]), fc_office._look(sys.argv[2], 2), len(re.findall('C9A227', z.read('ppt/slides/slide2.xml').decode())), len(re.findall('C9A227', z.read('ppt/slides/slide1.xml').decode()))]))", path.join(root, 'runtime', 'python'), path.join(two, 'solar.pptx')]))
  assert.match((await drawn(deck, 'a deck in forest green and gold colors')).colors, /dark green now with #C9A227/); assert.deepEqual(await held(), ['dark green', 'C9A227', 4, 2])
  await drawn(deck.map((s, i) => (i === 2 ? { ...s, bullets: ['4.2 years, then it earns'] } : s)), 'update slide 3 with the payback'); assert.deepEqual(await held(), ['dark green', 'C9A227', 4, 2], 'A later change keeps both colors')
  await drawn(deck, 'now use our brand colors #0B3D2E and #C9A227'); assert.deepEqual(await held(), ['#0B3D2E', 'C9A227', 4, 2]); await drawn(deck, 'make it burgundy please'); assert.deepEqual(await held(), ['burgundy', '', 0, 0])
  assert.match((await drawn([deck[0], deck[1], { ...deck[1], title: 'More' }], 'a deck')).same, /Slides 2 and 3 have the same points/)
  const looks = JSON.parse(await run(['-c', LOOKS, path.join(root, 'runtime', 'python')]))
  assert.deepEqual(Object.keys(looks).sort(), Object.keys(WISHES).filter((n) => n && n !== 'other').sort(), 'Both sides know the same colors')
  for (const [name, [got, contrast]] of Object.entries(looks)) { assert.equal(got, name); assert.ok(contrast >= 4.5, `${name}: ${contrast}`) }
  const made = (ask, from = Date.now(), file = 'mars.pptx', first = 'Mars') => docAnalytics({ action: 'build_slides', outputPath: file, slides: [{ title: first }, { title: first + ' facts', bullets: ['Red'], notes: 'Hello' }] }, folder, undefined, { ask, since: from }), build = async (...a) => (await made(...a)).colors
  assert.equal(await build('make a deck about mars'), undefined); const from = Date.now()
  assert.equal(await build(other, from), 'The deck is teal now, it was navy before.'); assert.equal(await build(other, from), 'The deck is teal now.', 'One job, one look')
  assert.equal(await build('add a slide about the moons'), undefined); assert.equal(await build('make it green'), 'The deck is dark green now, it was teal before.', 'Any other change keeps the colors')
  assert.equal(await build(other, Date.now(), 'mars_modern.pptx'), 'The deck is purple now, it was dark green before.')
  // Under a new name it is still the same deck, also when a title is longer or shorter. Another topic starts anew. After a loud color comes a calm one.
  assert.equal(await build('add a slide about the moons', Date.now(), 'mars_2.pptx', 'Mars trip'), undefined); assert.equal(await build('make it orange', Date.now(), 'mars_2.pptx'), 'The deck is orange now, it was purple before.')
  assert.equal(await build(other, Date.now(), 'mars_2.pptx'), 'The deck is navy now, it was orange before.'); assert.equal(await build(other, Date.now(), 'venus.pptx', 'Venus'), 'The deck is teal now.')
  await build('a pink deck about dogs', Date.now(), 'dogs_overview.pptx', 'Introduction'); assert.equal(await build(other, Date.now(), 'solar_overview.pptx', 'Introduction'), 'The deck is teal now.', 'General titles fit any topic')
  fs.copyFileSync(at('moved.pptx'), path.join(folder, 'own.pptx')); fs.writeFileSync(path.join(folder, '~$own.pptx'), 'x')
  const own = fs.readFileSync(path.join(folder, 'own.pptx')); assert.match((await made(other, Date.now(), 'own.pptx')).error, /^own\.pptx has a design,.* so nothing was written\./);
  const job2 = Date.now(); fs.utimesSync(path.join(folder, 'own.pptx'), job2 / 1000 + 5, job2 / 1000 + 5); assert.ok((await made(other, job2, 'own.pptx')).error, 'Also after a script changed it in this job'); assert.ok(own.equals(fs.readFileSync(path.join(folder, 'own.pptx'))), 'A deck of the person keeps its design')
  for (const [s, yes] of [['Yes, replace it', true], ['yes, replace the original own.pptx with it', true], ['overwrite own.pptx', true], ['replace my old deck with a new one about tea', true], ['yes please', false], ['ok, add a slide about costs', false],
    ["add a slide, but don't overwrite own.pptx", false], ['the picture is old, replace it', false], ['replace the chart on slide 2', false], ['replace the deck title', false], ['no, replace the original', true], ['do not change, move or overwrite own.pptx', false],
    ["don't, ever, overwrite own.pptx", false], ['ask me before you overwrite the original', false], ['will it overwrite the original?', false], ['replace the image file with mars.png', false]]) assert.equal(over(s), yes, s)
  assert.equal(await build(other, Date.now(), 'own_new.pptx'), 'The deck is teal now.', 'Nothing is said about colors that nobody knows'); assert.ok((await made('yes, replace it', Date.now(), 'own.pptx')).created)
  assert.equal(await build(other, Date.now(), 'own.pptx'), 'The deck is burgundy now, it was teal before.', 'The replaced deck has the colors of the new one')
  // Pictures that the new slides forget.
  fs.writeFileSync(path.join(folder, 'dot.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'))
  const photo = (slide) => docAnalytics({ action: 'build_slides', outputPath: 'photo.pptx', slides: [{ title: 'Photo', ...slide }] }, folder, undefined, { ask: 'make it green', since: Date.now() })
  assert.equal((await photo({ image: 'dot.png' })).lost, undefined); assert.match((await photo({})).lost, /^The deck had 1 picture before, and now it has none\./)
  // Behind a password, saved in PowerPoint, or with a chart from a script: that would be lost, too.
  fs.writeFileSync(path.join(folder, 'locked.pptx'), Buffer.from('d0cf11e0a1b11ae1', 'hex')); assert.ok((await made('make it green', Date.now(), 'locked.pptx')).error)
  const code = 'import sys, zipfile\na = zipfile.ZipFile(sys.argv[1])\nwith zipfile.ZipFile(sys.argv[2], "w") as b:\n    for n in a.namelist(): b.writestr(n, a.read(n).replace(b">FinalCommand<", sys.argv[3].encode()))\n    if sys.argv[4]: b.writestr(sys.argv[4], "x")'
  for (const [name, who, part] of [['edited', '>Somebody<', ''], ['chart', '>FinalCommand<', 'ppt/charts/chart1.xml']]) {
    await run(['-c', code, path.join(folder, 'own.pptx'), path.join(folder, name + '.pptx'), who, part]); assert.ok((await made('make it green', Date.now(), name + '.pptx')).error, name)
  }
  // "5 slides", and the model makes 4. It is sent back once.
  for (const [s, n] of [['make me a quick 5 slide presentation about mars exploration', 5], ['make five slides on tea', 5], ['create a 12-slide deck', 12], ['change it to 8 slides', 8], ['turn this report into 6 slides', 6], ['add 2 slides', 0], ['make up to 10 slides', 0], ['make no more than 5 slides', 0], ['make 8\u201310 slides', 0], ['make between 8 and 10 slides', 0],
    ['make five or six slides', 0], ['make it 10 slides max', 0], ['10 slides is too many, make it 5', 0], ['make the 12 slide deck shorter', 0], ['make my 20 slide deck a 5 slide summary', 0], ['make 2 slides per topic', 0],
    ['i want 3 slides about dogs', 3], ['we dont need 12 slides, 8 is enough', 0], ['make it 8 instead of 12 slides', 0], ['why did you make 12 slides, i asked for 8', 0], ['i need to remove 4 slides', 0], ['do we need 12 slides? make it 6', 0], ['i want the last 3 slides gone', 0]]) assert.equal(count(s), n, s)
  const job = Date.now(), four = 'make a 4 slide deck about mars'
  assert.equal((await made(four, job, 'four.pptx')).missing, 'The request asks for 4 slides, and this deck has 2. Build it again with all 4.'); assert.equal((await made(four, job, 'planet.pptx', 'Red world')).missing, 'The request asks for 4 slides, and this deck has 2. Say so in the answer.', 'Whatever the second try is called')
  assert.equal((await made('make a 2 slide deck about mars')).missing, undefined)
  const file = at('temp/wish/s.json'), keep = (seq) => (save(home, 's', other, seq), since('s', home))
  keep(1); fs.utimesSync(file, 5, 5); assert.equal(keep(1), 5000); assert.equal(keep(), 5000); assert.ok(keep(2) > 5000, 'The same words said again are a new request')
  pass('a deck gets the colors and the number of slides that the person asks for, and keeps its colors')
}

async function slides() {
  const code = 'import sys, json; sys.path.insert(0, sys.argv[1]); import fc_office; print(json.dumps(fc_office.slides(json.loads(sys.argv[2]), ".")))'
  const make = async (name, list) => JSON.parse(await run(['-c', code, path.join(root, 'runtime', 'python'), JSON.stringify({ outputPath: at(name), slides: list })]))
  const long = 'The committee reviewed the plan and agreed on most of it after a long evening'
  const [full, right] = await Promise.all([make('full.pptx', [{ title: 'Mars' }, { title: 'Facts', bullets: Array(13).fill(long) }, { title: 'Text', text: long.repeat(7) }]),
    make('right.pptx', [{ title: 'Mars', subtitle: 'The red planet' }, { title: 'Six', bullets: Array(6).fill(long.slice(0, 40)) }, { title: 'Table', table: Array(14).fill(['a', 'b']), bullets: [{ text: 'x y', level: 1 }], notes: long.repeat(9) }])])
  assert.match(full.note, /slide 2 has 13 bullets and 195 words, slide 3 has 1 bullet and \d+ words[^]*at most 6 short bullets/); assert.equal(full.slideCount, 3)
  assert.equal(right.note, undefined)
  pass('a slide with too much text to read is said, notes and tables do not count')
  // 423: a slide for the board had a table with its headings alone, and the answer spoke of all four regions in it.
  const { defects } = app('defects.cjs'), HEAD = ['Department', 'Headcount', 'Change'], look = (name, asked = 'make slides about the headcount') => defects(at(name), { asked, part: asked, about: '', twin: '', fresh: true, folder: home }).join('; ')
  const tables = { bare: [HEAD], blank: [HEAD, ['', '', ''], ['', '', '']], years: [['Revenue', '2024', '2025']], parts: { headers: HEAD, rows: [] }, full: [HEAD, ['Sales', '14', '+2'], ['IT', '6', '0'], ['HR', '3', '-1'], ['Legal', '2', '0']], box: [['Sales grew in every region']], figures: [['42%', '7 regions', '$1.2M']] }
  const built = Object.fromEntries(await Promise.all(Object.entries(tables).map(async ([n, table]) => [n, await make(n + '.pptx', [{ title: 'Staff' }, { title: 'Headcount', table }])])))
  for (const n of ['bare', 'blank', 'years', 'parts']) { assert.match(built[n].empty || '', /^The table on slide 2 has only its headings \((?:Department, Headcount, Change|Revenue, 2024, 2025)\) and no rows below them\..*build the deck again/, n); assert.match(look(n + '.pptx'), /has a table with only its headings \([^)]+\) and no data below them\. Put every row/, n) }
  for (const n of ['full', 'box', 'figures']) { assert.equal(built[n].empty, undefined, n); assert.doesNotMatch(look(n + '.pptx'), /only its headings/, n) }
  assert.doesNotMatch(look('bare.pptx', 'make a template deck with an empty table to fill in'), /only its headings/)
  pass('a table on a slide that has only its headings is said, a box and a band of figures are not')
}

function kinds() {
  const { wanted } = app('wanted-kind.cjs'), of = (s) => wanted(s).map((k) => k.ext[0]).join(), open = (s) => app('tool-groups.cjs').GROUPS.documents.words.test(s)
  for (const s of ['make a word resume for a junior software engineer', 'calculate thermal resistance for each unit in the csv here, tell me which one runs worst, and make a labeled cooling diagram svg plus a short word report',
    'turn this into a clean one page word resume that looks professional', 'write a word letter to my landlord about the heating', 'create a Word cover letter for this job', 'can you make a word résumé for me', 'make a one page word summary of this pdf',
    'put the notes into a word plan', 'make a 2 page word report about otters', 'prepare a microsoft word memo about the new hours', 'make one word document from these files']) { assert.equal(of(s), '.docx', s); assert.ok(open(s), s) }
  for (const s of ['write a 300 word summary of this', 'write a 1,500 word report about bees', 'give me a one word summary', 'write a two hundred word letter to my aunt', 'write a 5-word outline', 'in other words, write a report', 'create a word search for kids',
    'make a word cloud from this report', 'write a word list and a plan', 'how do i make a word resume', 'write a 2k word report on tea', 'write a max 50 word summary', 'do a word count of the report', 'summarize this letter word by word']) assert.equal(of(s), '', s)
  for (const s of ['write an eleven word summary', 'write a sixty-word report', 'write a 80ish word summary', 'create a 100 english word report', 'make a 4-letter word plan', 'write a multi word outline']) assert.equal(of(s), '', s)
  assert.equal(of('make a pretty word report about otters'), '.docx')
  for (const s of ['write a 300 word summary of this', 'write a 5-word outline', 'write a 2k word letter to my aunt', 'write a 80ish word summary']) assert.ok(!open(s), s)
  pass('"a word resume" is a Word file, and "a 300 word summary" is not')
}

function cards() {
  const { watch } = app('made-files.cjs'), on = {}, sent = [], folder = at('project'), put = (f) => { const p = path.resolve(folder, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'x'.repeat(2400)); return p }
  const agents = {}; watch({ on: (name, run) => { on[name] = run }, get: () => ({ get: (id) => agents[id] }) })
  const chat = (id, header = {}) => ({ session: { id, header: { cwd: folder, ...header }, append: (type, data) => sent.push([id, type, data]) } }), a = chat('a'), helper = agents.h = chat('h', { origin: 'subagent', parentSession: 'a' }), second = chat('i', { origin: 'subagent', parentSession: 'h' })
  let n = 0
  const step = (agent, name, args, text, isError = false) => on['tools/result']({ agent, name, arguments: args, callId: 'c' + ++n }, { isError, content: [{ type: 'text', text }] })
  const end = (agent, turn) => { sent.length = 0; on['agent/turn-stopping']({ agent, turn }); return sent.map(([, , d]) => d.files.map((f) => path.relative(folder, f.path).replaceAll('\\', '/'))).flat() }
  const start = (agent) => on['session/event'](agent.session, { type: 'turn/start' })
  start(a)
  for (const f of ['budget.xlsx', 'resume.md', 'resume.docx', 'chart.png', 'list.csv', 'tool.py', '.cache/a.pdf', 'node_modules/x/index.html', 'gone.pdf', 'helper.pdf', 'page.html', 'My page 2.pdf']) put(f)
  // Two files outside the project. Both are only made up: one on a desk, one in the temp folder of Windows.
  const far = 'Q:\\desk\\far.xlsx', scratch = 'Q:\\Users\\A\\AppData\\Local\\Temp\\scratch.xlsx', real = put('real.xlsx'), stat = fs.statSync; fs.statSync = (f, ...a) => stat(/^Q:.*\.xlsx$/.test(f) ? real : f, ...a)
  step(a, 'run_python', {}, JSON.stringify({ exitCode: 0, fileChanges: ['created chart.png (picture)', 'created list.csv (1 rows)', 'created tool.py', 'created .cache/a.pdf', 'created node_modules/x/index.html', 'created gone.pdf (2 pages)', 'created ' + scratch + ' (Sheet)', 'created ' + far + ' (Sheet)', 'deleted old.xlsx'] }))
  step(a, 'write', { file_path: 'resume.md' }, 'written'); step(a, 'write', { file_path: 'page.html' }, 'written'); step(a, 'web_browser', { action: 'pdf' }, 'Saved My page 2.pdf (1,204 KB) of https://example.com/a (1 KB) of b')
  step(a, 'doc_analytics', { action: 'convert_doc' }, JSON.stringify({ converted: path.join(folder, 'resume.docx') })); step(a, 'doc_analytics', {}, JSON.stringify({ created: path.join(folder, 'budget.xlsx') }))
  step(a, 'doc_analytics', {}, JSON.stringify({ created: path.join(folder, 'budget.xlsx') })); step(a, 'read', { file_path: 'chart.png' }, 'x'); step(a, 'write', { file_path: 'tool.py' }, 'Error: x', true)
  step(helper, 'doc_analytics', {}, JSON.stringify({ created: path.join(folder, 'helper.pdf') })); assert.deepEqual(end(helper, 1), []); fs.unlinkSync(path.join(folder, 'gone.pdf'))
  assert.deepEqual(end(a, 3), ['Q:/desk/far.xlsx', 'page.html', 'My page 2.pdf', 'resume.docx', 'budget.xlsx', 'helper.pdf', 'list.csv', 'chart.png'])
  assert.deepEqual([sent[0][0], sent[0][1], sent[0][2].turn, typeof sent[0][2].callId, sent[0][2].files[3]], ['a', 'deliverables/presented', 3, 'string', { path: path.join(folder, 'resume.docx'), description: 'Word, 2 KB' }])
  // The name of a file can hold " to ", and a helper can send a helper. A fault with the cards never ends the answer.
  start(a); put('old/letter to Bo.docx'); step(a, 'run_python', {}, JSON.stringify({ exitCode: 0, fileChanges: ['moved letter to Bo.docx to old/letter to Bo.docx'] })); step(second, 'doc_analytics', {}, JSON.stringify({ created: path.join(folder, 'helper.pdf') }))
  assert.deepEqual(end(a, 3), ['old/letter to Bo.docx', 'helper.pdf'])
  const broken = chat('b'); broken.session.append = () => { throw Error('no room') }; step(broken, 'doc_analytics', {}, JSON.stringify({ created: path.join(folder, 'budget.xlsx') })); assert.deepEqual(end(broken, 1), [])
  // An answer without a file has no cards, and a job that was stopped leaves none to the next one.
  start(a); assert.deepEqual(end(a, 4), []); step(a, 'doc_analytics', {}, JSON.stringify({ created: path.join(folder, 'budget.xlsx') })); start(a); assert.deepEqual(end(a, 5), [])
  assert.match(fs.readFileSync(path.join(root, 'app', 'work-connectors.cjs'), 'utf8'), /function observe\(ctx, scope\) \{[^}]*made-files\.cjs'\)\.watch\(ctx\)/)
  pass('every finished file gets a card, documents first, and what is hidden, gone or a program gets none')
}

async function panel() {
  const { Apps } = app('live-app.cjs'), loads = [], apps = new Apps({ first: 47000 + ((process.pid >> 2) % 60) * 100, changed: (_a, shows) => loads.push(open.filter(shows).map((u) => new URL(u).pathname)) })
  const site = at('site'); fs.mkdirSync(site); for (const [f, s] of [['a.csv', 'x,y\n1,2\n'], ['b.csv', 'x,y\n1,2\n'], ['index.html', '<h1>Hi</h1>'], ['note.txt', 'text']]) fs.writeFileSync(path.join(site, f), s)
  let open = []
  try {
    const one = await apps.page(path.join(site, 'a.csv'), site), near = (f) => new URL(f, one).href
    open = [one, near('b.csv'), near('index.html')]
    assert.deepEqual(open.map((u) => path.basename(apps.paper(u))), ['a.csv', 'b.csv', '']); for (const u of [near('note.txt?x=1'), near('gone.csv'), near('%2e%2e/secret.csv'), 'https://example.com/a.csv', 'nonsense', '']) assert.equal(apps.paper(u), u.includes('note') ? path.join(site, 'note.txt') : '', u)
    const change = async (f) => { loads.length = 0; fs.appendFileSync(path.join(site, f), ' '); for (let i = 0; i < 80 && !loads.length; i++) await new Promise((r) => setTimeout(r, 100)); return loads.flat().sort() }
    // A document is loaded again when it changed itself. A page is loaded again after any change, as before.
    assert.deepEqual(await change('b.csv'), ['/b.csv', '/index.html']); assert.deepEqual(await change('index.html'), ['/index.html'])
  } finally { apps.close() }
  // The two buttons, with a panel that has no window around it.
  const { Side } = app('side-panel.cjs'), { Browser } = app('browser.cjs'), down = at('down'); fs.mkdirSync(down)
  const asked = [], side = Object.assign(Object.create(Side.prototype), { copies: [], paper: (u) => (u.endsWith('a.csv') ? path.join(site, 'a.csv') : ''), start: async (f) => { asked.push(path.basename(f)); return asked.length > 1 ? 'No program for it' : '' }, outside: (u) => asked.push(u), tell() {}, relayout() {}, options: {},
    browser: { files: [], downloads: () => down, spot: Browser.prototype.spot, current: { url: 'http://localhost:1/a.csv' } } })
  await side.do('press', 'save'); await side.do('press', 'save'); assert.deepEqual(fs.readdirSync(down).sort(), ['a (1).csv', 'a.csv']); assert.deepEqual(side.copies.map((c) => c.name), ['a.csv', 'a (1).csv'])
  await side.do('press', 'outside'); await assert.rejects(side.do('press', 'outside'), /a\.csv did not open: No program for it/)
  side.browser.current.url = 'https://example.com/'; await side.do('press', 'outside'); await side.do('press', 'save'); assert.deepEqual(asked, ['a.csv', 'a.csv', 'https://example.com/']); assert.equal(fs.readdirSync(down).length, 2)
  pass('only the document that changed is loaded again, and it can be saved and opened in its own program')
}

const asked = [], server = http.createServer((q, r) => { asked.push(q.url); r.end() }).listen(0, '127.0.0.1', () => run(['-c', MAKE, 'http://127.0.0.1:' + server.address().port])
  .then(() => Promise.all([pages(), slides(), colors(), panel()])).then(() => { pdfs(); kinds(); cards() }).catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => server.close()))
