'use strict'
// Changes to a PDF that is there: pages, splitting, turning, forms, a signature, size and private text. The files are made here, the tool is
// called as the model calls it, and another reader looks at what came out.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawnSync } = require('node:child_process')
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fc-pdf-'))), root = path.join(__dirname, '..')
process.env.DSH_HOME = path.join(temp, 'home')
process.env.FC_KEEP = path.join(process.env.DSH_HOME, 'temp', 'undo', 'commands')
fs.mkdirSync(process.env.FC_KEEP, { recursive: true })
// Nothing in the temp folder is kept, so that has to be another one than the folder of the work.
process.env.TEMP = process.env.TMP = path.join(process.env.DSH_HOME, 'temp')
// Elsewhere the packages come with the Python on the PATH, and only the part that keeps replaced files is taken from here.
process.env.PYTHONPATH = process.platform === 'win32' ? ['research', 'science'].map((x) => path.join(root, 'runtime', x)).join(';') : path.join(root, 'runtime', 'python')
const app = (n) => require('../app/' + n), { docAnalytics, meant, output, pdfChange } = app('pro-workbench.cjs')
let count = 0
const failed = [], check = (ok, what, got) => { count++; if (!ok) failed.push(what + (got === undefined ? '' : ': ' + JSON.stringify(got)?.slice(0, 500))) }
const dir = path.join(temp, 'work'), at = (f) => path.join(dir, f), has = (f) => fs.existsSync(at(f))
fs.mkdirSync(dir)
const MAKE = String.raw`import sys,io,random
from fpdf import FPDF
from PIL import Image,ImageDraw
from pypdf import PdfWriter,PdfReader
from pypdf.generic import *
d=sys.argv[1]
f=FPDF(); f.set_font('Helvetica',size=12); links=[f.add_link(page=n) for n in range(1,7)]
for n in range(1,7):
    f.add_page(); f.start_section(f'Chapter {n}'); f.set_font('Helvetica',size=12)
    f.multi_cell(0,8,f'Page number {n}. SECRETWORD{n}\nThe client Anna Berg lives in Bergen. Account DE89 3704 0044 0532 0130 00.' if n in(1,2) else f'Page number {n}. SECRETWORD{n}\nNothing about people. Bergmann is a hill.')
    if n==1: f.cell(60,8,'go to page 5',link=links[4],new_x='LMARGIN',new_y='NEXT'); f.cell(60,8,'site',link='https://example.com/a')

f.set_title('Report about Anna Berg'); f.output(d+'/six.pdf')
# contract to sign
f=FPDF(); f.add_page(); f.set_font('Helvetica',size=12); f.cell(0,10,'Agreement',new_x='LMARGIN',new_y='NEXT'); f.set_y(220); f.cell(0,6,'_______________________',new_x='LMARGIN',new_y='NEXT'); f.cell(0,6,'Signature of the tenant',new_x='LMARGIN',new_y='NEXT'); f.ln(10); f.cell(0,6,'Signed by:'); f.output(d+'/sign.pdf')
im=Image.new('RGBA',(600,200),(0,0,0,0)); ImageDraw.Draw(im).line([(20,150),(200,30),(300,170),(560,40)],fill=(10,20,160,255),width=12); im.save(d+'/sig.png')
# scan
random.seed(1); im=Image.effect_noise((1240,1754),60).convert('RGB'); im.save(d+'/scan.jpg',quality=95)
f=FPDF(); f.add_page(); f.image(d+'/scan.jpg',0,0,210,297); f.add_page(); f.set_font('Helvetica',size=12); f.cell(0,10,'Call Anna Berg'); f.output(d+'/scan.pdf')
# form
f=FPDF(unit='pt',format=(595,842)); f.add_page(); f.set_font('Helvetica',size=11)
f.text(60,100,'Full name:'); f.text(60,140,'Post code:'); f.text(90,180,'I agree to the terms'); f.text(60,220,'Country:'); f.text(60,260,'Pay by:'); f.text(130,260,'card'); f.text(200,260,'cash'); f.text(200,300,'Notes'); f.add_page(); f.text(60,100,'Date of birth:')
w=PdfWriter(clone_from=PdfReader(io.BytesIO(bytes(f.output()))))
N=NameObject; F=FloatObject
def rect(x,y,X,Y): return ArrayObject([F(x),F(842-Y),F(X),F(842-y)])
fields=ArrayObject()
def add(pg,dic,top=True):
    a=DictionaryObject({N('/Type'):N('/Annot'),N('/Subtype'):N('/Widget'),N('/F'):NumberObject(4)}); a.update({N(k):v for k,v in dic.items()}); r=w._add_object(a)
    p=w.pages[pg]; p.setdefault(N('/Annots'),ArrayObject()).append(r)
    if top: fields.append(r)
    return r
T=TextStringObject; DA=T('/Helv 11 Tf 0 g')
add(0,{'/FT':N('/Tx'),'/T':T('f1_01'),'/DA':DA,'/Rect':rect(130,86,330,104),'/Ff':NumberObject(2)})
add(0,{'/FT':N('/Tx'),'/T':T('f1_02'),'/DA':DA,'/Rect':rect(130,126,230,144),'/MaxLen':NumberObject(5)})
def look(on):
    def st(t):
        s=StreamObject(); s._data=t; s.update({N('/Type'):N('/XObject'),N('/Subtype'):N('/Form'),N('/BBox'):ArrayObject([F(0),F(0),F(12),F(12)])}); return w._add_object(s)
    return DictionaryObject({N('/N'):DictionaryObject({N(on):st(b'0 0 12 12 re f'),N('/Off'):st(b'0 0 12 12 re S')})})
add(0,{'/FT':N('/Btn'),'/T':T('c1'),'/Rect':rect(60,170,72,182),'/AP':look('/Ja'),'/AS':N('/Off'),'/V':N('/Off')})
add(0,{'/FT':N('/Ch'),'/T':T('land'),'/Ff':NumberObject(1<<17),'/DA':DA,'/Rect':rect(130,206,230,224),'/Opt':ArrayObject([ArrayObject([T('DE'),T('Germany')]),ArrayObject([T('NO'),T('Norway')])])})
par=DictionaryObject({N('/FT'):N('/Btn'),N('/T'):T('pay'),N('/Ff'):NumberObject((1<<15)|(1<<14)),N('/V'):N('/Off')}); pr=w._add_object(par); fields.append(pr)
par[N('/Kids')]=ArrayObject([add(0,{'/Parent':pr,'/Rect':rect(115,250,127,262),'/AP':look('/card'),'/AS':N('/Off')},False),add(0,{'/Parent':pr,'/Rect':rect(185,250,197,262),'/AP':look('/cash'),'/AS':N('/Off')},False)])
# one field with a box on both pages
par=DictionaryObject({N('/FT'):N('/Tx'),N('/T'):T('born'),N('/DA'):DA}); pr=w._add_object(par); fields.append(pr)
par[N('/Kids')]=ArrayObject([add(0,{'/Parent':pr,'/Rect':rect(400,86,500,104)},False),add(1,{'/Parent':pr,'/Rect':rect(140,86,300,104)},False)])
font=DictionaryObject({N('/Type'):N('/Font'),N('/Subtype'):N('/Type1'),N('/BaseFont'):N('/Helvetica'),N('/Encoding'):N('/WinAnsiEncoding')})
w._root_object[N('/AcroForm')]=w._add_object(DictionaryObject({N('/Fields'):fields,N('/DA'):DA,N('/DR'):DictionaryObject({N('/Font'):DictionaryObject({N('/Helv'):w._add_object(font)})})}))
w.write(d+'/form.pdf')

w=PdfWriter(clone_from=PdfReader(d+'/six.pdf')); w.encrypt('secret'); w.write(d+'/locked.pdf')
w=PdfWriter(clone_from=PdfReader(d+'/six.pdf')); s=w._add_object(DictionaryObject({N('/Type'):N('/Sig'),N('/ByteRange'):ArrayObject([NumberObject(0)]*4)})); a=w._add_object(DictionaryObject({N('/Type'):N('/Annot'),N('/Subtype'):N('/Widget'),N('/FT'):N('/Sig'),N('/T'):T('seal'),N('/V'):s,N('/Rect'):rect(0,0,0,0)}))
w.pages[0].setdefault(N('/Annots'),ArrayObject()).append(a); w._root_object[N('/AcroForm')]=w._add_object(DictionaryObject({N('/Fields'):ArrayObject([a]),N('/SigFlags'):NumberObject(3)})); w.write(d+'/sealed.pdf')
open(d+'/broken.pdf','wb').write(b'%PDF-1.4 this is nothing')
`
const LOOK = String.raw`
import sys, json, re
from pypdf import PdfReader
out = {}
for f in sys.argv[1:]:
    r = PdfReader(f); whole = b""
    for n in sorted({n for x in r.xref.values() for n in x} | set(r.xref_objStm)):
        try: o = r.get_object(n)
        except Exception: continue
        if hasattr(o, "get_data") and o.get("/Subtype") != "/Image":
            whole += o.get_data()
        # The last number is where the reader lies in memory. By chance it holds any four digits that a check looks for.
        whole += re.sub(r"(IndirectObject\(\d+, \d+), \d+\)", r"\1)", repr(o)).encode()
    out[f.replace("\\", "/").split("/")[-1]] = {"text": [p.extract_text() or "" for p in r.pages], "turn": [p.get("/Rotate", 0) for p in r.pages], "marks": [x.title for x in r.outline if not isinstance(x, list)], "whole": whole.decode("latin-1"),
        "pictures": [len(p.images) for p in r.pages], "fields": {k: str(v.get("/V")) for k, v in (r.get_fields() or {}).items()}}
print(json.dumps(out))
`
const python = app('platform-env.cjs').pythonBin(root)
function py(code, ...more) {
  const r = spawnSync(python, ['-B', '-c', code, ...more], { encoding: 'utf8', windowsHide: true, cwd: dir, maxBuffer: 1 << 28, env: { ...process.env, FC_KEEP: '', PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } })
  if (r.status !== 0) throw Error(r.stderr || String(r.error))
  return r.stdout
}
const look = (...files) => { const all = JSON.parse(py(LOOK, ...files.map(at))); return files.length > 1 ? all : Object.values(all)[0] }
const pdf = (change, file, more = {}) => docAnalytics({ action: 'change_pdf', change, file, ...more }, dir)
const words = (page) => /Page number (\d)/.exec(page)?.[1]

async function pages() {
  let r = await pdf('keep_pages', 'six.pdf', { pages: '2-3, 1', outputPath: 'some.pdf' }), s = look('some.pdf')
  check(r.created === at('some.pdf') && s.text.map(words).join() === '2,3,1', 'pages in the order that was asked for', [r, s.text])
  check(!/SECRETWORD[456]/.test(s.whole), 'nothing of the other pages stays inside the file')
  check(s.marks.length === 3, 'the bookmarks of the pages stay', s.marks)
  r = await pdf('remove_pages', 'six.pdf', { pages: '5', outputPath: 'less.pdf' }); s = look('less.pdf')
  check(s.text.map(words).join('') === '12346' && !/SECRETWORD5/.test(s.whole) && /example\.com/.test(s.whole), 'one page taken out, the link to a web page stays', r)
  r = await pdf('remove_pages', 'six.pdf', { pages: '1-6', outputPath: 'none.pdf' })
  check(r.error && !has('none.pdf'), 'a PDF without any page is not made', r)
  r = await pdf('keep_pages', 'six.pdf', { pages: '9', outputPath: 'none.pdf' })
  check(/Nothing was written/.test(r.error) && !has('none.pdf'), 'a page that is not there is said', r)
  r = await pdf('split', 'six.pdf', { outputPath: 'parts' })
  check(r.files === 6 && fs.readdirSync(at('parts')).length === 6 && words(look('parts/' + fs.readdirSync(at('parts')).sort()[3]).text[0]) === '4', 'one file for each page', r)
  const before = fs.readdirSync(at('parts')).map((f) => fs.statSync(at('parts/' + f)).mtimeMs).join()
  r = await pdf('split', 'six.pdf', { outputPath: 'parts' })
  check(r.error && fs.readdirSync(at('parts')).map((f) => fs.statSync(at('parts/' + f)).mtimeMs).join() === before, 'splitting replaces no file', r)
  r = await pdf('split', 'six.pdf', { pages: 'every 4', outputPath: 'half.pdf' })
  check(r.files === 2 && has('half_1-4.pdf') && has('half_5-6.pdf'), 'parts of four pages', r)
  r = await pdf('split', 'six.pdf', { pages: '1-2,4', outputPath: 'p.pdf' })
  check(r.files === 2 && r.pagesInNoFile === '3, 5-6', 'pages that are in no part are said', r)
  const made = app('step-notes.cjs').results('doc_analytics', {}, JSON.stringify(r), dir)
  check(made.length === 2, 'every part of a split PDF counts as made', made)
  r = await pdf('rotate', 'six.pdf', { pages: '1', degrees: 'left', outputPath: 'turned.pdf' }); s = look('turned.pdf')
  check(s.turn.join() === '270,0,0,0,0,0', 'only this page is turned', [r, s.turn])
}
async function forms() {
  let r = await pdf('fill_form', 'form.pdf'), s
  check(r.count === 6 && /Nothing was written/.test(r.note) && JSON.stringify(r.fields).includes('Full name') && !JSON.stringify(r).includes('created'), 'without values it lists the fields with their printed names', r)
  r = await pdf('fill_form', 'form.pdf', { outputPath: 'filled.pdf', values: { 'Full name': 'Łukasz Müller', f1_02: '12345', c1: true, land: 'Norway', pay: 'cash', born: '1990-02-03' } }); s = look('filled.pdf')
  check(s.fields.f1_01 === 'Łukasz Müller' && s.fields.f1_02 === '12345' && s.fields.c1 === '/Ja' && s.fields.land === 'NO' && s.fields.pay === '/cash' && s.fields.born === '1990-02-03', 'text, box, list, choice and a field on two pages', [r, s.fields])
  // The model looks at what it made. A form that looked empty there was thrown away and replaced by a page of plain text.
  const seen = (f) => { const to = path.join(temp, 'seen.png'), r = spawnSync(python, [path.join(root, 'app', 'document_search.py'), '--page', at(f), '1', to], { encoding: 'utf8', windowsHide: true }); return r.status ? r.stderr : fs.readFileSync(to).toString('base64') }
  check(seen('form.pdf') !== seen('filled.pdf') && seen('form.pdf').length > 500, 'a filled form is not drawn as an empty one')
  const read = (f) => JSON.parse(spawnSync(python, [path.join(root, 'app', 'document_search.py'), '--text', at(f), path.join(temp, 'cache'), '5'], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' }, windowsHide: true }).stdout).parts?.map((x) => x[1]).join('\n') || ''
  const told = read('filled.pdf')
  check(/Filled into the form on this page:/.test(told) && told.includes(': Łukasz Müller') && /pay: cash/.test(told) && /land: Norway/.test(told) && !/Filled into/.test(read('form.pdf')) && read('filled.pdf') === told, 'and its values are read with the text', told)
  r = await pdf('fill_form', 'form.pdf', { outputPath: 'part.pdf', values: { c1: 'yes' } })
  check(r.requiredButEmpty?.length === 1 && r.stillEmpty?.length === 5, 'what is still empty is said', r)
  for (const [values, what] of [[{ f1_02: '123456' }, 'a value that is too long'], [{ zzz: '1' }, 'a field that is not there'], [{ land: 'Mars' }, 'a value that the list does not have']]) {
    r = await pdf('fill_form', 'form.pdf', { outputPath: 'bad.pdf', values })
    check(/Nothing was written/.test(r.error) && !has('bad.pdf'), what, r)
  }
  r = await pdf('fill_form', 'six.pdf')
  check(/no fields/.test(r.error), 'a PDF without a form', r)
  await pdf('keep_pages', 'filled.pdf', { pages: '1', outputPath: 'first.pdf' }); s = look('first.pdf')
  check(s.text.length === 1 && s.fields.f1_01 === 'Łukasz Müller' && s.fields.pay === '/cash', 'a page of a form keeps its fields and values', s.fields)
}
async function rest() {
  let r = await pdf('add_picture', 'sign.pdf', { picture: 'sig.png', near: 'Signature of the tenant', outputPath: 'signed.pdf' }), s = look('signed.pdf')
  check(s.pictures.join() === '1' && /no digital signature/.test(r.note) && /Signature of the tenant/.test(s.text[0]), 'a picture of a signature next to its words', r)
  r = await pdf('add_picture', 'sign.pdf', { picture: 'sig.png', near: 'Nowhere at all', outputPath: 'x.pdf' })
  check(r.error && !has('x.pdf'), 'words that are not there', r)
  r = await pdf('add_picture', 'sign.pdf', { picture: 'nothing.png', outputPath: 'x.pdf' })
  check(/not found/.test(r.error), 'a picture that is not there', r)
  const big = fs.statSync(at('scan.pdf')).size
  r = await pdf('shrink', 'scan.pdf', { outputPath: 'small.pdf' })
  check(fs.statSync(at('small.pdf')).size < big * 0.7 && look('small.pdf').text[1].includes('Anna Berg'), 'a scan gets smaller and its text stays text', r)
  r = await pdf('black_out', 'turned.pdf', { texts: ['Anna Berg', 'DE89370400440532013000', 'Nobody'], outputPath: 'black.pdf' }); s = look('black.pdf')
  check(!/Anna|0532/.test(s.whole + s.text.join()) && s.text.length === 6 && words(s.text[3]) === '4' && r.notFound?.join() === 'Nobody', 'the words are gone from the whole file, also from its title', r)
  check(/^\d+ in all: 1 on page 1, /.test(r.blackedOut?.['Anna Berg']), 'how often on which page', r.blackedOut)
  check(look('turned.pdf').text.join().includes('Anna Berg'), 'the original stays as it is')
  r = await pdf('black_out', 'filled.pdf', { texts: 'Łukasz Müller', outputPath: 'black2.pdf' }); s = look('black2.pdf')
  check(r.created && !s.whole.includes('ukasz') && !Object.values(s.fields).join().includes('ukasz'), 'also a value in a form', r)
  r = await pdf('black_out', 'scan.pdf', { texts: 'Anna Berg', outputPath: 'black3.pdf' })
  check(r.notSearchedBecauseScanned === '1' && /look through/.test(r.note), 'a scanned page that nobody could search is said', r)
  r = await pdf('black_out', 'six.pdf', { texts: 'Zorro', outputPath: 'x.pdf' })
  check(/Nothing was written/.test(r.error) && !has('x.pdf'), 'nothing found, nothing written', r)
  r = await pdf('black_out', 'six.pdf', { texts: 'Anna Berg', outputPath: 'six.pdf' })
  check(/another outputPath/.test(r.error), 'the original is not replaced by the blackened one', r)
  // Files that cannot be worked on, and calls that lack something.
  r = await pdf('split', 'locked.pdf', { outputPath: 'x' })
  check(r.error && /password|locked/i.test(r.error) && !has('x'), 'a PDF with a password', r)
  r = await pdf('split', 'broken.pdf', { outputPath: 'x' })
  check(/Nothing was written/.test(r.error), 'a broken PDF', r)
  r = await pdf('rotate', 'sealed.pdf', { degrees: 90, outputPath: 'seal.pdf' })
  check(/digital signature/.test(r.signature), 'a digital signature that no longer counts is said', r)
  r = await pdf('rotate', 'gone.pdf', { degrees: 90, outputPath: 'x.pdf' })
  check(/Nothing was written/.test(r.error), 'a file that is not there', r)
  r = await pdf('merge', 'six.pdf', { outputPath: 'x.pdf' })
  check(/convert_doc/.test(r.error), 'putting files together is the work of convert_doc', r)
  r = await pdf('rotate', 'six.pdf', { degrees: 90 })
  check(path.basename(r.created || '') === 'six_turned.pdf' && has('six_turned.pdf'), 'without a place the result goes beside the original', r)
  r = await docAnalytics({ action: 'change_pdf', change: 'shrink', outputPath: 'x.pdf' }, dir)
  check(/needs the document/.test(r.error), 'no PDF', r)
  // In place, and back again.
  const was = fs.readFileSync(at('less.pdf'))
  r = await pdf('rotate', 'less.pdf', { degrees: 180, outputPath: 'less.pdf' })
  check(/undo_file/.test(r.replaced) && look('less.pdf').turn[0] === 180, 'the same file can be changed', r)
  const back = app('local-tools.cjs').workspaceUndo('chat', { action: 'undo_file', file: 'less.pdf', cwd: dir })
  check(fs.readFileSync(at('less.pdf')).equals(was), 'undo brings the old file back', back)
}
function names() {
  const say = (a) => meant(a) + ':' + pdfChange(a)
  for (const [a, want] of [
    [{ action: 'change_pdf', change: 'black_out', file: 'a.pdf' }, 'change_pdf:black_out'], [{ action: 'split', file: 'a.pdf' }, 'change_pdf:split'], [{ action: 'redact', file: 'a.pdf' }, 'change_pdf:black_out'],
    [{ action: 'edit', change: 'rotate', file: 'a.pdf' }, 'change_pdf:rotate'], [{ action: 'change_pdf', change: 'compress', file: 'a.pdf' }, 'change_pdf:shrink'], [{ action: 'merge', file: 'a.pdf|b.pdf' }, 'convert_doc:'],
    [{ action: 'extract', file: 'a.pdf' }, 'extract_doc:'], [{ action: 'extract_doc', file: 'a.pdf', change: 'split' }, 'extract_doc:'], [{ action: 'fill', file: 'a.xlsx' }, 'fill:'],
  ]) check(say(a) === want, 'which work a call means ' + JSON.stringify(a), say(a))
  check(output({ action: 'split', file: 'a.pdf', output: 'parts' }) === 'parts' && output({ action: 'change_pdf', change: 'fill_form', file: 'a.pdf' }) === '', 'where the result goes')
  const goes = (change, more = {}) => output({ action: 'change_pdf', change, file: 'docs/a.pdf', ...more })
  check(goes('rotate') === 'docs/a_turned.pdf' && goes('split') === 'docs/a_parts' && goes('fill_form', { values: { a: 1 } }) === 'docs/a_filled.pdf' && goes('fill_form', { values: {} }) === '' && goes('shrink', { outputPath: 'b.pdf' }) === 'b.pdf', 'a place that was left out')
  check(/Save as: docs\/a_small\.pdf/.test(app('ask-words.cjs').words('doc_analytics', { action: 'change_pdf', change: 'shrink', file: 'docs/a.pdf' })[1]), 'and the question names it')
  const ask = app('ask-words.cjs').words('doc_analytics', { action: 'change_pdf', change: 'black_out', file: 'a.pdf', texts: ['Anna Berg'], outputPath: 'b.pdf' })
  check(ask[0] === 'Take this text out of the PDF for good?' && /Text to take out: Anna Berg/.test(ask[1]) && /Save as: b\.pdf/.test(ask[1]), 'the question says what is done', ask)
  const { intent } = app('work-connectors.cjs')
  for (const s of ['Extract pages 2-4 of contract.pdf', 'Split contract.pdf into one file per page', 'Make scan.pdf smaller', 'Find Anna Berg in contract.pdf and redact it']) check(!intent(s).fileTool && !intent(s).select, 'no reader is forced on: ' + s, intent(s).select)
  for (const s of ['Extract the text of page 2 from contract.pdf', 'Which pages of contract.pdf mention rent?', 'Tell me when to sign contract.pdf']) check(intent(s).fileTool === 'read_document', 'still read: ' + s, intent(s).fileTool)
}
// The engine turns down the whole tool when a field is described in a way that it does not know, and then the app has no such tool.
function described() {
  const tools = [], { register } = app('work-connectors.cjs')
  register({ tools: { register: (t) => tools.push(t) }, on() {}, get() {}, effect() {} }, (t) => t)
  const tool = tools.find((t) => t.name === 'doc_analytics'), odd = (s, at) => [...(s.type === 'object' && typeof s.additionalProperties !== 'boolean' ? [at] : []), ...Object.entries(s.properties || {}).flatMap(([k, x]) => odd(x, at + '.' + k)), ...(s.items ? odd(s.items, at + '[]') : [])]
  const bad = tools.flatMap((t) => Object.entries(t.parameters || {}).flatMap(([k, s]) => odd(s, t.name + '.' + k)))
  check(tool && !bad.length, 'every table in a tool says whether other names are allowed', bad)
  const { validate } = app('tool-gate.cjs'), plain = Object.fromEntries(Object.entries(tool.parameters).map(([k, { required, ...s }]) => [k, s])), list = [{ type: 'function', function: { name: tool.name, parameters: { type: 'object', properties: plain, required: ['action'] } } }]
  const sent = (more) => { const c = { id: 'a', type: 'function', function: { name: tool.name, arguments: JSON.stringify({ action: 'change_pdf', file: 'a.pdf', ...more }) } }, no = validate(c, list); return no || JSON.parse(c.function.arguments) }
  check(sent({ pages: 3 }).pages === '3' && sent({ degrees: '90' }).degrees === 90 && sent({ values: '{"Name": "Anna Berg"}' }).values?.Name === 'Anna Berg' && sent({ texts: '["Anna Berg", "Bergen"]' }).texts?.length === 2, 'small slips in a call are put right')
}
// "keep_pages: 2,4" as the change failed three times in a row, and the full path of the result stood in the answer (290).
async function told() {
  for (const [more, want] of [
    [{ change: 'keep_pages: 2,4' }, '2,4'], [{ change: 'keep_pages: [2, 4]' }, '2,4'], [{ change: 'extract pages 3 and 1' }, '3,1'], [{ change: 'keep_pages(pages: 2-3)' }, '2,3'], [{ change: 'keep_pages: 2,4', pages: '2, 4' }, '2,4'],
    [{ change: 'remove_pages: last 2' }, '1,2,3,4'], [{ change: 'keep_pages', pages: [2, 4] }, '2,4'],
  ]) {
    const r = await pdf(undefined, 'six.pdf', { ...more, outputPath: 'joined.pdf' }), got = r.created && look('joined.pdf').text.map(words).join()
    check(got === want, 'pages inside the change ' + JSON.stringify(more), [r, got])
    fs.rmSync(at('joined.pdf'), { force: true })
  }
  const { lacks, near } = app('pro-workbench.cjs'), lack = (more) => lacks({ action: 'change_pdf', file: 'six.pdf', ...more })
  // Two different wishes in one call, or words that name no pages, are never guessed at.
  for (const more of [{ change: 'keep_pages: 2,4', pages: '1' }, { change: 'keep_pages: all but 2' }, { change: 'rotate: 90' }, { change: 'black_out: 4711' }, { pages: '2,4' }]) check(/has to be one of/.test(lack(more)), 'still sent back ' + JSON.stringify(more), lack(more))
  const like = (more) => JSON.parse(/Example: (\{.*?\})/.exec(lack(more))?.[1] || '{}')
  check(like({ pages: '1, 3' }).change === 'keep_pages' && like({ pages: '1, 3' }).pages === '1, 3' && like({ pages: '1, 3' }).outputPath === 'six_pages.pdf' && like({ outputPath: 'b.pdf' }).outputPath === 'b.pdf' && like({ change: 'remove_pages' }).change === 'remove_pages' && !lack(like({ change: 'remove_pages' })), 'the message shows a call that works', lack({ pages: '1, 3' }))

  // Through the tool itself, as the engine runs it.
  const tools = []
  app('work-connectors.cjs').register({ tools: { register: (t) => tools.push(t) }, on() {}, get() {}, effect() {} }, (t) => t)
  const run = (args) => tools.find((t) => t.name === 'doc_analytics').execute(args, { agent: { session: { id: 'paths', header: { cwd: dir } } } })
  let r = await run({ action: 'change_pdf', change: 'keep_pages', file: at('six.pdf'), pages: '2', outputPath: at('sub/two.pdf') })
  check(r.created === 'sub/two.pdf' && has('sub/two.pdf'), 'a result in the project has its short name', r)
  r = await run({ action: 'change_pdf', change: 'rotate', degrees: 90, file: r.created, outputPath: 'turned.pdf' })
  check(r.created === 'turned.pdf' && look('turned.pdf').turn[0] === 90, 'and the next step finds it by that name', r)
  r = await run({ action: 'change_pdf', change: 'split', file: 'six.pdf', outputPath: 'cut' })
  check(r.created?.length === 6 && r.created.every((f) => /^cut\/[^\\/]+\.pdf$/.test(f) && has(f)), 'so do the parts of a split', r)
  const outside = path.join(temp, 'elsewhere.pdf')
  r = await run({ action: 'change_pdf', change: 'keep_pages', file: 'six.pdf', pages: '1', outputPath: outside })
  check(r.created === outside && fs.existsSync(outside), 'a file outside the project keeps its full path', r)
  r = await run({ action: 'extract_doc', file: 'no such.pdf' })
  check(r.error && !r.error.includes(dir) && /no such\.pdf/.test(r.error), 'an error names no folder of this PC either', r)
  // The same as Windows writes it.
  const home = 'C:\\Users\\me\\Final (1)\\General', win = (x) => near(x, home, path.win32)
  check(win({ created: home + '\\sub\\a.pdf' }).created === 'sub/a.pdf' && win({ converted: 'c:\\users\\ME\\final (1)\\general\\a.pdf' }).converted === 'a.pdf', 'Windows paths in the project')
  for (const f of ['D:\\a.pdf', 'C:\\Users\\me\\Final (1)\\General 2\\a.pdf', 'C:\\Users\\me\\a.pdf', '\\\\nas\\share\\a.pdf']) check(win({ created: f }).created === f && win({ error: `Not found: ${f}` }).error === `Not found: ${f}`, 'Windows paths outside stay whole: ' + f, win({ created: f }))
  check(win({ created: home + '\\..a.pdf' }).created === '..a.pdf', 'a name that starts with two dots')
  check(win({ error: `No such file: '${(home + '\\sub\\a.pdf').replaceAll('\\', '\\\\')}'` }).error === "No such file: 'sub\\\\a.pdf'", 'a path as Python prints it', win({ error: `No such file: '${(home + '\\sub\\a.pdf').replaceAll('\\', '\\\\')}'` }))
}
// Another PDF that was there before the chat keeps its place, also with full access.
function kept() {
  process.env.FINALCOMMAND_KEY = 'x'
  const id = 'pdf-chat', later = Date.now() + 5000
  const gate = (args) => app('file-access.cjs').gate({ get: () => ({ current: () => 'full-files' }) }, { name: 'doc_analytics', arguments: { action: 'change_pdf', file: 'six.pdf', change: 'rotate', degrees: 90, ...args }, agent: { session: { id, header: { cwd: dir, createdAt: later } } } }, { kind: 'allow' })
  const r = gate({ outputPath: 'sign.pdf' })
  check(r.kind === 'deny' && /sign\.pdf was there before this chat.*sign_2\.pdf/.test(r.reason), 'an older PDF is not replaced by another one', r)
  check(['fresh.pdf', 'six.pdf'].every((f) => gate({ outputPath: f }).kind === 'allow') && gate({ change: 'split', outputPath: 'parts' }).kind === 'allow', 'a new name, the file itself and a folder for the parts are fine')
  // A step that can only fail is sent back, so nobody has to allow it first.
  for (const [a, want] of [[{ change: 'remove_pages', degrees: undefined }, /which pages/], [{ change: 'keep_pages', pages: ' ' }, /which pages/], [{ change: 'black_out Martha Quennell' }, /has to be one of.*texts/], [{ change: 'black_out', texts: [] }, /has to go as texts/], [{ change: 'add_picture' }, /path of the picture/]]) {
    const r = gate(a)
    check(r.kind === 'deny' && want.test(r.reason) && /Nothing was written/.test(r.reason), 'a call that lacks something is not asked about', { a, r })
  }
  check([{ change: 'remove_pages', pages: 2 }, { change: 'black_out', texts: 'Anna' }, { change: 'add_picture', image: 'sig.png' }, { change: 'split' }, { change: 'shrink' }, { change: 'fill_form' }].every((a) => gate(a).kind === 'allow'), 'a call that has everything goes on')
}
// Auto and Ask know folders as Windows writes them.
function asking() {
  if (process.platform !== 'win32') return console.log('PdfChecks: the questions of Ask and Auto are checked on Windows only')
  const auto = app('auto-mode.cjs'), calm = app('harmless.cjs'), run = (a) => auto.fine('doc_analytics', { action: 'change_pdf', file: 'six.pdf', ...a }, dir, 'chat')
  for (const a of [{ change: 'rotate', degrees: 90, outputPath: 'r.pdf' }, { change: 'split', outputPath: 'new parts' }, { change: 'split', outputPath: '.' }, { change: 'add_picture', picture: 'sig.png', outputPath: 'r.pdf' }, { change: 'black_out', texts: ['Anna'], outputPath: 'r.pdf' }]) check(run(a), 'Auto runs ' + JSON.stringify(a))
  for (const a of [{ change: 'rotate', degrees: 90, outputPath: '..\\r.pdf' }, { change: 'split', outputPath: '..' }, { change: 'add_picture', picture: 'C:\\Users\\me\\sig.png', outputPath: 'r.pdf' }, { file: '..\\a.pdf', change: 'shrink', outputPath: 'r.pdf' }, { change: 'shrink', outputPath: 'r.pdf', output: 'x' }, { change: 'shrink', outputPath: '.git\\r.pdf' }, { change: 'shrink', outputPath: 'run.bat' }]) check(!run(a), 'Auto asks for ' + JSON.stringify(a))
  const quiet = (a) => calm.quiet('doc_analytics', { action: 'change_pdf', file: 'form.pdf', ...a }, dir)
  check(quiet({ change: 'fill_form' }) && !quiet({ change: 'fill_form', values: { a: 1 }, outputPath: 'f.pdf' }) && !quiet({ change: 'shrink', outputPath: 'f.pdf' }), 'only the list of the fields is read without a question')
}
// "Not enough horizontal space": fpdf does not say why, so the app does, and the advice has to work in a real PDF.
function noRoom() {
  const { repeats, stuck } = app('file-feedback.cjs'), line = "new_x='LMARGIN', new_y='NEXT'", code = (body) => `from fpdf import FPDF\np = FPDF(); p.add_page(); p.set_font('Helvetica', size=12)\n${body}\np.output('room.pdf')\nimport fc_seen; print(fc_seen.crossed('room.pdf'))`
  const run = (body) => { fs.writeFileSync(at('room.py'), code(body)); return spawnSync(python, ['room.py'], { cwd: dir, encoding: 'utf8', env: { ...process.env, FC_SHOW_VALUES: '1' } }) }
  const row = (end) => `p.cell(60, 8, 'Spend'); p.cell(0, 8, '48,500'${end})\np.multi_cell(0, 8, 'Revenue')`, full = (end) => `p.multi_cell(0, 8, 'Spend'${end})\np.multi_cell(0, 8, 'Revenue'${end})`
  const steps = [{ role: 'user', content: 'make a one page pdf' }]
  for (const [i, body] of [row(''), full(''), "p.cell(0, 8, 'Spend')\np.multi_cell(0, 8, 'Margin')"].entries()) {
    const r = run(body)
    check(r.status === 1 && /ended at the right edge[^]*new_x='LMARGIN', new_y='NEXT'/.test(r.stderr), 'a full line is named as the cause', r.stderr)
    steps.push({ role: 'assistant', tool_calls: [{ id: 'r' + i, function: { name: 'run_python', arguments: JSON.stringify({ code: body }) } }] }, { role: 'tool', tool_call_id: 'r' + i, content: JSON.stringify({ exitCode: 1, stderr: r.stderr }) })
  }
  const notes = repeats(steps)
  check(!notes.has(steps[2]) && /2 times now[^]*convert_doc/.test(notes.get(steps[4])) && /3 times now[^]*convert_doc/.test(notes.get(steps[6])), 'the same mistake with another text counts as the same', [...notes.values()])
  const long = (end) => "p.cell(0, 8, 'Spend'" + end + ")\n" + 'p.set_font_size(12)\n'.repeat(30) + "p.multi_cell(0, 8, 'Margin')", call = (body) => ({ id: 'n', function: { name: 'run_python', arguments: JSON.stringify({ code: body }) } })
  const failed3 = [1, 2, 3].flatMap((i) => [{ role: 'assistant', tool_calls: [{ ...call(long('') + ' #' + i), id: 'l' + i }] }, { role: 'tool', tool_call_id: 'l' + i, content: steps[6].content }])
  check(!stuck([steps[0], ...failed3], call(long(', ' + line))), 'the repaired script may run, although the line that failed is the same')
  for (const body of [row(', ' + line), full(', ' + line)]) { const r = run(body); check(r.status === 0 && /'over': \[\]/.test(r.stdout), 'the advice gives a PDF without texts on top of each other', r.stdout + r.stderr) }
  const over = run("p.cell(0, 8, 'Spend')\np.set_x(p.l_margin); p.multi_cell(p.epw, 8, 'Revenue')")
  check(over.status === 0 && !/'over': \[\]/.test(over.stdout), 'set_x alone prints over the line', over.stdout + over.stderr)
  for (const body of ["p.multi_cell(2, 8, 'Wide')", "p.set_x(50); p.multi_cell(2, 8, 'Wide')", "with p.table() as t: t.row(['Word'] * 80)"]) { const r = run(body); check(/A width of \d\.\d is too narrow[^]*landscape/.test(r.stderr) && !/right edge/.test(r.stderr), 'a narrow column is named as the cause', r.stderr) }
  const other = run("p.set_font('Nowhere')"); check(other.status === 1 && !/right edge|too narrow/.test(other.stderr), 'another error of fpdf gets no such advice', other.stderr)
}
;(async () => {
  py(MAKE, dir)
  names()
  described()
  await pages(), await forms(), await rest(), await told()
  kept()
  asking()
  noRoom()
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  console.log(failed.length ? `PdfChecks: ${failed.length} of ${count} failed\n- ${failed.join('\n- ')}` : `PdfChecks: ${count} passed`)
  process.exitCode = failed.length ? 1 : 0
})()
